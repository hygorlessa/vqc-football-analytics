import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { CloudStorageService } from '../server/services/cloudStorageService';
import { CoachTacticalReferenceInputSchema } from '../server/analytics/tacticalSchemeBenchmark';

const API = readFileSync(new URL('../server/routes/api.ts', import.meta.url), 'utf8');
const REPO = readFileSync(new URL('../server/db/firestoreRepository.ts', import.meta.url), 'utf8');

const withEnv = async (env: Record<string, string | undefined>, run: () => Promise<void> | void) => {
  const saved: Record<string, string | undefined> = {};
  for (const key of Object.keys(env)) { saved[key] = process.env[key]; if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key]; }
  try { await run(); } finally { for (const key of Object.keys(saved)) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; } }
};

test('PR #73 security hardening', async (t) => {
  await t.test('object-path ownership has no path-shape exemptions', () => {
    const owned = (storageObjectPath: string) => CloudStorageService.isObjectPathOwnedByUser({ storageObjectPath, userId: 'alpha' });
    assert.equal(owned('vqc-film/users/alpha/teams/t1/clips/a.mp4'), true);
    for (const hostile of [
      'vqc-film/users/beta/uploads/x.mp4',
      'uploads/x.mp4',
      'C:\\Users\\hygor\\Downloads\\Novas Análises\\Wide - Clip 013.mp4',
      'C:/Windows/win.ini',
      '/etc/passwd',
      'vqc-film/users/alpha/../beta/uploads/x.mp4',
      'Novas Análises/x.mp4'
    ]) assert.equal(owned(hostile), false, hostile);
  });

  await t.test('local media resolves only inside VQC_LOCAL_MEDIA_ROOT, outside production, for LOCAL buckets', async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-local-media-'));
    const root = path.join(base, 'root');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(root); fs.mkdirSync(outside);
    const inside = path.join(root, 'clip.mp4');
    const secret = path.join(outside, 'secret.txt');
    fs.writeFileSync(inside, 'video'); fs.writeFileSync(secret, 'secret');
    try {
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'development' }, async () => {
        assert.equal(CloudStorageService.resolveLocalMediaPath('LOCAL', inside), fs.realpathSync(inside));
        assert.equal(CloudStorageService.resolveLocalMediaPath('LOCAL_DISK', inside), fs.realpathSync(inside));
        assert.equal(CloudStorageService.resolveLocalMediaPath('LOCAL', secret), null, 'file outside the root');
        assert.equal(CloudStorageService.resolveLocalMediaPath('LOCAL', path.join(root, '..', 'outside', 'secret.txt')), null, 'dot-dot traversal');
        assert.equal(CloudStorageService.resolveLocalMediaPath('LOCAL', root), null, 'a directory is not media');
        assert.equal(CloudStorageService.resolveLocalMediaPath('LOCAL', path.join(root, 'missing.mp4')), null);
        assert.equal(CloudStorageService.resolveLocalMediaPath('my-real-bucket', inside), null, 'a real bucket name never reads the disk');
        const served = await CloudStorageService.inspectObject({ storageBucket: 'LOCAL', storageObjectPath: inside });
        assert.equal(served.status, 'AVAILABLE');
        const denied = await CloudStorageService.inspectObject({ storageBucket: 'LOCAL', storageObjectPath: secret });
        assert.equal(denied.status, 'NOT_FOUND');
        assert.ok(!JSON.stringify(denied).includes('secret.txt'), 'the error never echoes the server path');
        await assert.rejects(() => CloudStorageService.getFileStream({ storageBucket: 'LOCAL', storageObjectPath: secret }), (err: any) => err.httpStatus === 404);
      });
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: root, NODE_ENV: 'production' }, () => {
        assert.equal(CloudStorageService.resolveLocalMediaPath('LOCAL', inside), null, 'never in production');
      });
      await withEnv({ VQC_LOCAL_MEDIA_ROOT: undefined, NODE_ENV: 'development' }, () => {
        assert.equal(CloudStorageService.resolveLocalMediaPath('LOCAL', inside), null, 'off unless a root is configured');
      });
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  await t.test('only the LOCAL buckets use the local branch; a file that merely exists on disk is not enough', async () => {
    // Offline by design: a real bucket name would reach Google Cloud Storage, which tests must never do.
    const service = readFileSync(new URL('../server/services/cloudStorageService.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(service, /fs\.existsSync\(params\.storageObjectPath\)/);
    assert.equal(CloudStorageService.isLocalMediaBucket('LOCAL'), true);
    assert.equal(CloudStorageService.isLocalMediaBucket('LOCAL_DISK'), true);
    assert.equal(CloudStorageService.isLocalMediaBucket('analise-de-videos-prod'), false);
    assert.equal(await CloudStorageService.getPlaybackUrl({ clipId: 'c1', storageBucket: 'LOCAL', storageObjectPath: 'anything' }), '/api/clips/c1/stream');
  });

  await t.test('stream route: forbidden clips are denied before any seed fallback and the path exemption is gone', () => {
    const route = API.slice(API.indexOf("router.get('/clips/:id/stream'"), API.indexOf("router.get('/clips/:id/stream'") + 2600);
    assert.ok(route.indexOf("clipLookup.status === 'FORBIDDEN'") < route.indexOf('SEED_CLIPS.find'), 'FORBIDDEN is handled before the seed fallback');
    assert.doesNotMatch(route, /includes\(':'\)|startsWith\('\/'\)/);
    assert.match(route, /isLocalMediaBucket\(clip\.storageBucket\)/);
  });

  await t.test('team matrix and scout packet fall back only to the caller\'s legacy snaps without a teamId', () => {
    assert.match(API, /async function teamSnapsWithLegacyFallback/);
    assert.match(API, /!s\.teamId &&/);
    assert.doesNotMatch(API, /const ownerSnaps = await FirestoreRepository\.getSnaps\(req\.user!\.uid\)/);
    assert.equal((API.match(/teamSnapsWithLegacyFallback\(req\.params\.teamId/g) || []).length, 2);
  });

  await t.test('membership e-mails and user ids are for managers only', () => {
    const route = API.slice(API.indexOf("router.get('/teams/:teamId/memberships'"), API.indexOf("router.get('/teams/:teamId/memberships'") + 800);
    assert.match(route, /role === 'HEAD_COACH' \|\| req\.teamContext\?\.role === 'COORDINATOR'/);
    assert.match(route, /email: '', userId: ''/);
  });

  await t.test('playbook roles follow the spec: only head coach and coordinator write, no player read', () => {
    const write = API.match(/PLAYBOOK_STUDIO_WRITE_ROLES[^=]*=\s*\[([^\]]*)\]/)![1];
    const read = API.match(/PLAYBOOK_STUDIO_READ_ROLES[^=]*=\s*\[([^\]]*)\]/)![1];
    assert.deepEqual([...write.matchAll(/'(\w+)'/g)].map((m) => m[1]), ['HEAD_COACH', 'COORDINATOR']);
    assert.deepEqual([...read.matchAll(/'(\w+)'/g)].map((m) => m[1]), ['HEAD_COACH', 'COORDINATOR', 'POSITION_COACH', 'SCOUT']);
  });

  await t.test('coach tactical reference input fails closed', () => {
    const ok = CoachTacticalReferenceInputSchema.safeParse({ coverage: 'COVER 3 SKY', partition: 'DEVELOPMENT' });
    assert.equal(ok.success, true);
    for (const bad of [
      {}, { coverage: '' }, { coverage: 'x'.repeat(65) }, { coverage: 123 }, { coverage: { $gt: '' } },
      { coverage: 'COVER 2', provenance: 'COACH_VERIFIED_INDEPENDENT' }, { coverage: 'COVER 2', partition: 'TRAIN' }, { coverage: 'COVER 2', ownerId: 'someone-else' }
    ]) assert.equal(CoachTacticalReferenceInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
    assert.match(API, /CoachTacticalReferenceInputSchema\.safeParse\(req\.body\)/);
    assert.doesNotMatch(REPO, /ref_tac_\$\{reference\.snapId\}_\$\{Date\.now\(\)\}/);
  });

  await t.test('resetting the demo never writes a clip under a shared, un-namespaced id', () => {
    const seeding = REPO.slice(REPO.indexOf('for (const c of SEED_CLIPS)'), REPO.indexOf('for (const c of SEED_CLIPS)') + 400);
    assert.match(seeding, /\$\{ownerId\}_\$\{c\.clipId\}/);
    assert.doesNotMatch(seeding, /doc\(c\.clipId\)/);
  });
});
