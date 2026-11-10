/**
 * Deleting a game (Film Room) removes the game with its clips, snaps, snap artifacts, audit jobs, audit lock and local media files; it is owner-only
 * and leaves the owner's other games alone. Gated (emulator pair on separate ports); see tests/support/securityIsolationHarness.ts for how to run.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {SECURITY_RUN, log, must, startSecurityHarness} from './support/securityIsolationHarness';

test('delete game: cascade, owner-only, other games untouched', {skip: !SECURITY_RUN, timeout: 120000}, async () => {
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-delgame-'));
  const savedRoot = process.env.VQC_LOCAL_MEDIA_ROOT;
  process.env.VQC_LOCAL_MEDIA_ROOT = mediaRoot;
  const h = await startSecurityHarness();
  try {
    const [owner, other] = [await h.user('owner'), await h.user('other')];
    const g1 = await h.api(owner, 'POST', '/games', {opponent: 'Delete Me', date: '2026-11-09'});
    const g2 = await h.api(owner, 'POST', '/games', {opponent: 'Keep Me', date: '2026-11-09'});
    must(g1.status === 201 && g2.status === 201, 'could not create the two games');
    const [gameId, keepId]: [string, string] = [g1.json.gameId, g2.json.gameId];

    const objectPath = `users/${owner.uid}/delgame-${h.stamp}/clip.mp4`;
    const file = path.join(mediaRoot, objectPath);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, 'video');
    const clipId = 'CLIP-delgame-' + h.stamp;
    await h.admin.collection('clips').doc(clipId).set({
      clipId, gameId, ownerId: owner.uid, filename: 'clip.mp4', originalFilename: 'clip.mp4', mimeType: 'video/mp4', sizeBytes: 5,
      storageBucket: 'LOCAL', storageObjectPath: objectPath, uploadStatus: 'PENDING', createdAt: new Date().toISOString()
    });
    const withClip = await h.api(owner, 'POST', '/snaps', {gameId, clipId});
    const withoutClip = await h.api(owner, 'POST', '/snaps', {gameId});
    const keepSnap = await h.api(owner, 'POST', '/snaps', {gameId: keepId});
    must(withClip.status === 201 && withoutClip.status === 201 && keepSnap.status === 201,
      `could not create the snaps (${withClip.status}, ${withoutClip.status}, ${keepSnap.status})`);
    const snapIds: string[] = [withClip.json.snapId, withoutClip.json.snapId];
    await h.admin.collection('observations').doc('OBS-delgame-' + h.stamp).set({observationId: 'OBS-delgame-' + h.stamp, ownerId: owner.uid, snapId: snapIds[0], gameId});
    await h.admin.collection('gameAuditJobs').doc('JOB-delgame-' + h.stamp).set({jobId: 'JOB-delgame-' + h.stamp, ownerId: owner.uid, gameId, status: 'COMPLETED'});
    await h.admin.collection('gameAuditJobs').doc(`LOCK_${owner.uid}_${gameId}`).set({ownerId: owner.uid, activeJobId: 'JOB-delgame-' + h.stamp});

    const exists = async (col: string, id: string) => (await h.admin.collection(col).doc(id).get()).exists;
    const state = async () => ({
      game: await exists('games', gameId), clip: await exists('clips', clipId), snaps: [await exists('snaps', snapIds[0]), await exists('snaps', snapIds[1])],
      observation: await exists('observations', 'OBS-delgame-' + h.stamp), job: await exists('gameAuditJobs', 'JOB-delgame-' + h.stamp),
      lock: await exists('gameAuditJobs', `LOCK_${owner.uid}_${gameId}`), file: fs.existsSync(file)
    });
    const intact = {game: true, clip: true, snaps: [true, true], observation: true, job: true, lock: true, file: true};
    assert.deepEqual(await state(), intact, 'the fixture is complete before the delete');

    // Another owner cannot delete it, and cannot even tell it exists.
    const foreign = await h.api(other, 'DELETE', `/games/${gameId}`);
    assert.equal(foreign.status, 404);
    assert.deepEqual(await state(), intact, 'a foreign delete changes nothing');

    const res = await h.api(owner, 'DELETE', `/games/${gameId}`);
    log(`delete game: status=${res.status} body=${JSON.stringify(res.json)}`);
    assert.equal(res.status, 200);
    assert.equal(res.json.clips, 1);
    assert.equal(res.json.snaps, 2);
    assert.deepEqual(await state(), {game: false, clip: false, snaps: [false, false], observation: false, job: false, lock: false, file: false},
      'the game and everything in it are gone, including the local file');

    assert.equal(await exists('games', keepId), true, 'the owner\'s other game is untouched');
    assert.equal(await exists('snaps', keepSnap.json.snapId), true, 'and so are its snaps');
    assert.equal((await h.api(owner, 'DELETE', `/games/${gameId}`)).status, 404, 'a second delete is a plain 404');
    const listed = await h.api(owner, 'GET', '/games');
    assert.deepEqual((listed.json as Array<{gameId: string}>).map((g) => g.gameId).filter((id) => [gameId, keepId].includes(id)), [keepId]);
  } finally {
    await h.close();
    if (savedRoot === undefined) delete process.env.VQC_LOCAL_MEDIA_ROOT; else process.env.VQC_LOCAL_MEDIA_ROOT = savedRoot;
    fs.rmSync(mediaRoot, {recursive: true, force: true});
  }
});
