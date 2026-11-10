/** Deleting clips, snaps and games also removes their files in development disk mode, and never anything outside VQC_LOCAL_MEDIA_ROOT. No emulator. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {StorageCleanupService} from '../server/services/storageCleanupService';
import type {SnapMaster} from '../server/types/football';

const KEYS = ['VQC_LOCAL_MEDIA_ROOT', 'GCS_BUCKET', 'GCS_BUCKET_NAME', 'VQC_STORAGE_BUCKET', 'NODE_ENV'] as const;

function withLocalRoot<T>(fn: (root: string, outside: string) => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-cleanup-'));
  const root = path.join(base, 'media');
  fs.mkdirSync(root);
  const outside = path.join(base, 'outside.txt');
  fs.writeFileSync(outside, 'must survive');
  process.env.VQC_LOCAL_MEDIA_ROOT = root;
  for (const k of ['GCS_BUCKET', 'GCS_BUCKET_NAME', 'VQC_STORAGE_BUCKET']) delete process.env[k];
  process.env.NODE_ENV = 'test';
  return fn(root, outside).finally(() => {
    for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    fs.rmSync(base, {recursive: true, force: true});
  });
}

const put = (root: string, rel: string) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, 'x');
  return file;
};

test('a file in the local media root is deleted; a missing one and an empty path are not', () => withLocalRoot(async (root) => {
  const file = put(root, 'users/u1/clips/a.mp4');
  assert.equal(await StorageCleanupService.deleteObjectIfExists('LOCAL', 'users/u1/clips/a.mp4'), true);
  assert.equal(fs.existsSync(file), false);
  assert.equal(await StorageCleanupService.deleteObjectIfExists('LOCAL', 'users/u1/clips/a.mp4'), false, 'already gone');
  assert.equal(await StorageCleanupService.deleteObjectIfExists('LOCAL', ''), false);
  assert.equal(await StorageCleanupService.deleteObjectIfExists('', 'x.mp4'), false);
}));

test('a path that leaves the media root never deletes anything', () => withLocalRoot(async (root, outside) => {
  put(root, 'inside.mp4');
  assert.equal(await StorageCleanupService.deleteObjectIfExists('LOCAL', '../outside.txt'), false);
  assert.equal(await StorageCleanupService.deleteObjectIfExists('LOCAL', outside), false, 'an absolute path outside the root');
  assert.equal(fs.readFileSync(outside, 'utf8'), 'must survive');
  assert.equal(fs.existsSync(path.join(root, 'inside.mp4')), true);
}));

test('without the local root nothing on disk is touched', () => withLocalRoot(async (root) => {
  const file = put(root, 'keep.mp4');
  delete process.env.VQC_LOCAL_MEDIA_ROOT;
  assert.equal(await StorageCleanupService.deleteObjectIfExists('LOCAL', 'keep.mp4'), false);
  assert.equal(fs.existsSync(file), true);
}));

test('deleting a snap removes its sub-clip and its frames in development disk mode', () => withLocalRoot(async (root) => {
  const files = ['snaps/s1/clip.mp4', 'snaps/s1/f0.jpg', 'snaps/s1/f1.jpg'].map((rel) => put(root, rel));
  const snap = {
    snapClipObjectPath: 'snaps/s1/clip.mp4',
    extractedFrames: [{storageBucket: 'LOCAL', storageObjectPath: 'snaps/s1/f0.jpg'}, {storageBucket: 'LOCAL', storageObjectPath: 'snaps/s1/f1.jpg'}]
  } as unknown as SnapMaster;
  assert.equal(await StorageCleanupService.deleteSnapArtifacts(snap), 3);
  assert.deepEqual(files.map((f) => fs.existsSync(f)), [false, false, false]);
}));
