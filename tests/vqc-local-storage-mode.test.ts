import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { CloudStorageService } from '../server/services/cloudStorageService';
import { handleLocalUploadChunk, LOCAL_UPLOAD_CHUNK_MAX_BYTES } from '../server/routes/localUpload';
import type { ClipRecord } from '../server/types/football';
import { meteredVertexCall } from '../server/services/aiUsageMeter';

const KEYS = ['VQC_LOCAL_MEDIA_ROOT', 'NODE_ENV', 'GCS_BUCKET', 'GCP_PROJECT_ID'] as const;
async function withEnv(env: Partial<Record<(typeof KEYS)[number], string | undefined>>, run: () => Promise<void> | void) {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) { if (k in env) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; } }
  try { await run(); } finally { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
}

const clipFor = (root: string, over: Partial<ClipRecord> = {}): ClipRecord => ({
  clipId: 'CLIP-1', gameId: 'G1', ownerId: 'alpha', teamId: 't', filename: 'a.mp4', originalFilename: 'a.mp4', mimeType: 'video/mp4',
  sizeBytes: 10, storageBucket: 'LOCAL', storageObjectPath: 'vqc-film/users/alpha/teams/t/clips/CLIP-1/a.mp4', gcsUri: '',
  uploadStatus: 'PENDING', analysisStatus: 'NOT_STARTED', createdAt: '', updatedAt: '', ...over
}) as ClipRecord;

async function serve(clip: ClipRecord | null, owner = 'alpha') {
  const app = express();
  app.use((req, _res, next) => { (req as any).user = { uid: owner }; next(); });
  app.put('/api/local-upload/:clipId', (req, res) => handleLocalUploadChunk(req, res, {
    getClipWithAccessCheck: async (uid) => !clip ? { status: 'NOT_FOUND' } : clip.ownerId !== uid ? { status: 'FORBIDDEN' } : { status: 'FOUND', clip }
  }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/local-upload/CLIP-1`;
  return { base, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}
const put = (url: string, body: Buffer | null, range: string) => fetch(url, { method: 'PUT', headers: { 'Content-Range': range, 'Content-Type': 'video/mp4' }, body: body as unknown as BodyInit | null });

test('local storage mode (development only)', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-local-root-'));
  try {
    await t.test('it is on only with a root, outside production and without a GCS bucket', async () => {
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development', GCS_BUCKET: undefined, GCP_PROJECT_ID: undefined }, () => assert.equal(CloudStorageService.isLocalStorageMode(), true));
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: undefined, NODE_ENV: 'development', GCS_BUCKET: undefined }, () => assert.equal(CloudStorageService.isLocalStorageMode(), false));
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'production', GCS_BUCKET: undefined }, () => assert.equal(CloudStorageService.isLocalStorageMode(), false));
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development', GCS_BUCKET: 'a-real-bucket' }, () => assert.equal(CloudStorageService.isLocalStorageMode(), false, 'a configured bucket always wins'));
    });

    await t.test('status, default bucket and content types describe the local mode; paid AI refuses to start from it', async () => {
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development', GCS_BUCKET: undefined, GCP_PROJECT_ID: undefined }, async () => {
        const status = CloudStorageService.getStatus();
        assert.deepEqual([status.isConfigured, status.storageMode, status.bucketName, status.missingVariables], [true, 'LOCAL_DEVELOPMENT', 'LOCAL', []]);
        assert.equal(CloudStorageService.defaultStorageBucket(), 'LOCAL');
        let invoked = false;
        await assert.rejects(() => meteredVertexCall(async () => { invoked = true; return {}; }, {} as never), /AI_REQUIRES_CLOUD_STORAGE/);
        assert.equal(invoked, false, 'the provider closure is never called');
      });
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: undefined, GCS_BUCKET: undefined, GCP_PROJECT_ID: undefined }, () => {
        const status = CloudStorageService.getStatus();
        assert.deepEqual([status.isConfigured, status.storageMode], [false, 'MISCONFIGURED'], 'without local mode a missing bucket is still a misconfiguration');
        assert.equal(CloudStorageService.defaultStorageBucket(), '');
      });
      assert.deepEqual(['a.mp4', 'a.MOV', 'f.jpg', 'f.JPEG', 'f.png', 'x.bin'].map((n) => CloudStorageService.localContentType(n)),
        ['video/mp4', 'video/quicktime', 'image/jpeg', 'image/jpeg', 'image/png', 'application/octet-stream']);
    });

    await t.test('write paths are confined to the root', async () => {
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development' }, () => {
        const ok = CloudStorageService.resolveLocalWritePath('vqc-film/users/alpha/x.mp4');
        assert.ok(ok.startsWith(fs.realpathSync(root) + path.sep));
        for (const bad of ['../x.mp4', 'vqc-film/../../x', '/etc/passwd', 'C:\\x.mp4', 'a\\b', '', 'vqc-film/users/alpha/../beta/x']) {
          assert.throws(() => CloudStorageService.resolveLocalWritePath(bad), Error, bad);
        }
      });
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'production' }, () => assert.throws(() => CloudStorageService.resolveLocalWritePath('x.mp4')));
    });

    await t.test('initiate, finalize, copy in and out work on disk with relative object paths', async () => {
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development', GCS_BUCKET: undefined, GCP_PROJECT_ID: undefined }, async () => {
        const session = await CloudStorageService.createResumableUploadSession({ userId: 'alpha', teamId: 't', gameId: 'G1', clipId: 'CLIP-2', originalFilename: 'a.mp4', mimeType: 'video/mp4', sizeBytes: 3 });
        assert.equal(session.storageBucket, 'LOCAL');
        assert.equal(session.uploadUrl, '/api/local-upload/CLIP-2');
        assert.equal(session.gcsUri, '');
        assert.ok(!path.isAbsolute(session.storageObjectPath));
        await assert.rejects(() => CloudStorageService.finalizeUpload({ clipId: 'CLIP-2', storageBucket: 'LOCAL', storageObjectPath: session.storageObjectPath }), (e: any) => e.errorCode === 'GCS_OBJECT_NOT_FOUND' || e.statusCode === 404 || /not found/i.test(e.message));
        fs.writeFileSync(CloudStorageService.resolveLocalWritePath(session.storageObjectPath), Buffer.from('abc'));
        const done = await CloudStorageService.finalizeUpload({ clipId: 'CLIP-2', storageBucket: 'LOCAL', storageObjectPath: session.storageObjectPath });
        assert.deepEqual([done.sizeBytes, done.confirmed], [3, true]);
        const scratch = path.join(os.tmpdir(), `vqc-dl-${Date.now()}.mp4`);
        await CloudStorageService.downloadToLocalFile({ storageBucket: 'LOCAL', storageObjectPath: session.storageObjectPath, destLocalPath: scratch });
        assert.equal(fs.readFileSync(scratch, 'utf8'), 'abc');
        const up = await CloudStorageService.uploadLocalFile({ localPath: scratch, destObjectPath: 'vqc-film/users/alpha/games/G1/snaps/S1/frames/frame_01.jpg', contentType: 'image/jpeg' });
        assert.deepEqual([up.storageBucket, up.gcsUri], ['LOCAL', '']);
        assert.equal((await CloudStorageService.inspectObject({ storageBucket: 'LOCAL', storageObjectPath: up.storageObjectPath })).status, 'AVAILABLE');
        fs.rmSync(scratch, { force: true });
      });
    });

    await t.test('chunked upload speaks the resumable protocol: 308 with Range, resync, 200 when complete', async () => {
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development', GCS_BUCKET: undefined, GCP_PROJECT_ID: undefined }, async () => {
        const clip = clipFor(root);
        const srv = await serve(clip);
        try {
          const probe0 = await put(srv.base, null, 'bytes */10');
          assert.equal(probe0.status, 308);
          assert.equal(probe0.headers.get('range'), null, 'nothing persisted yet');
          const first = await put(srv.base, Buffer.from('01234'), 'bytes 0-4/10');
          assert.equal(first.status, 308);
          assert.equal(first.headers.get('range'), 'bytes=0-4');
          const resync = await put(srv.base, Buffer.from('56789'), 'bytes 7-11/10'.replace('7-11', '8-9')); // not at the persisted offset
          assert.equal(resync.status, 308);
          assert.equal(resync.headers.get('range'), 'bytes=0-4', 'the client is told what is really on disk');
          const probe = await put(srv.base, null, 'bytes */10');
          assert.equal(probe.headers.get('range'), 'bytes=0-4');
          const last = await put(srv.base, Buffer.from('56789'), 'bytes 5-9/10');
          assert.equal(last.status, 200);
          assert.equal(fs.readFileSync(CloudStorageService.resolveLocalWritePath(clip.storageObjectPath), 'utf8'), '0123456789');
          assert.equal((await put(srv.base, null, 'bytes */10')).status, 200, 'a finished upload probes as complete');
        } finally { await srv.close(); }
      });
    });

    await t.test('bad requests are refused and a short or long chunk leaves nothing half-written', async () => {
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development', GCS_BUCKET: undefined, GCP_PROJECT_ID: undefined }, async () => {
        const clip = clipFor(root, { clipId: 'CLIP-3', sizeBytes: 8, storageObjectPath: 'vqc-film/users/alpha/teams/t/clips/CLIP-3/b.mp4' });
        const srv = await serve(clip);
        const url = srv.base.replace('CLIP-1', 'CLIP-3');
        try {
          assert.equal((await put(url, Buffer.from('abcd'), '')).status, 400, 'no Content-Range');
          assert.equal((await put(url, Buffer.from('abcd'), 'bytes 0-3/99')).status, 400, 'declared size differs from the registered clip');
          assert.equal((await put(url, Buffer.from('abcd'), 'bytes 3-9/8')).status, 400, 'range past the end');
          assert.equal((await put(url, Buffer.from('ab'), 'bytes 0-3/8')).status, 400, 'shorter than declared');
          assert.equal((await put(url, Buffer.from('abcdefg'), 'bytes 0-3/8')).status, 400, 'longer than declared');
          const target = CloudStorageService.resolveLocalWritePath(clip.storageObjectPath);
          assert.equal(fs.existsSync(target) ? fs.statSync(target).size : 0, 0, 'failed chunks are rolled back');
          assert.ok(LOCAL_UPLOAD_CHUNK_MAX_BYTES >= 8 * 1024 * 1024, 'the 8 MiB browser chunk fits');
          assert.equal((await put(url, Buffer.alloc(1), `bytes 0-${LOCAL_UPLOAD_CHUNK_MAX_BYTES}/${LOCAL_UPLOAD_CHUNK_MAX_BYTES + 1}`)).status, 400);
        } finally { await srv.close(); }
      });
    });

    await t.test('only the owner of a pending local clip can upload, and only in local storage mode', async () => {
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development', GCS_BUCKET: undefined, GCP_PROJECT_ID: undefined }, async () => {
        const other = await serve(clipFor(root), 'beta');
        try { assert.equal((await put(other.base, Buffer.from('x'), 'bytes 0-0/10')).status, 403); } finally { await other.close(); }
        const missing = await serve(null);
        try { assert.equal((await put(missing.base, Buffer.from('x'), 'bytes 0-0/10')).status, 404); } finally { await missing.close(); }
        const done = await serve(clipFor(root, { uploadStatus: 'UPLOADED' }));
        try { assert.equal((await put(done.base, Buffer.from('x'), 'bytes 0-0/10')).status, 409); } finally { await done.close(); }
        const cloud = await serve(clipFor(root, { storageBucket: 'a-real-bucket' }));
        try { assert.equal((await put(cloud.base, Buffer.from('x'), 'bytes 0-0/10')).status, 409, 'a cloud clip never takes local bytes'); } finally { await cloud.close(); }
      });
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: undefined, NODE_ENV: 'development' }, async () => {
        const off = await serve(clipFor(root));
        try { assert.equal((await put(off.base, Buffer.from('x'), 'bytes 0-0/10')).status, 404); } finally { await off.close(); }
      });
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'production' }, async () => {
        const prod = await serve(clipFor(root));
        try { assert.equal((await put(prod.base, Buffer.from('x'), 'bytes 0-0/10')).status, 404); } finally { await prod.close(); }
      });
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
