/**
 * Regression: a client-supplied audit jobId cannot overwrite a gameAuditJobs document that belongs to another owner.
 * The same route works for the caller without the foreign id, so a refusal is not an unrelated failure.
 * Gated (emulator pair on separate ports); see tests/support/securityIsolationHarness.ts for how to run.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {SECURITY_RUN, log, must, startSecurityHarness} from './support/securityIsolationHarness';

test('audit job id: a client-supplied jobId cannot overwrite another owner\'s job', {skip: !SECURITY_RUN, timeout: 120000}, async () => {
  const h = await startSecurityHarness();
  try {
    const [victim, attacker] = [await h.user('v'), await h.user('x')];
    const victimJobId = 'AUDIT-JOB-sec-validation-' + h.stamp;
    const victimLockId = `LOCK_${victim.uid}_GAME-victim-${h.stamp}`;
    const victimDocs = {
      [victimJobId]: {jobId: victimJobId, gameId: 'GAME-victim-' + h.stamp, ownerId: victim.uid, status: 'COMPLETED', mode: 'COMPLETE_AUDIT', marker: 'victim-original'},
      [victimLockId]: {ownerId: victim.uid, activeJobId: victimJobId, expiresAt: new Date(Date.now() + 600000).toISOString(), marker: 'victim-lock'}
    };
    for (const [id, data] of Object.entries(victimDocs)) await h.admin.collection('gameAuditJobs').doc(id).set(data);

    const game = await h.api(attacker, 'POST', '/games', {opponent: 'Dummy Audit', date: '2026-11-09'});
    must(game.status === 201 && game.json?.gameId, 'the attacker could not create a game (status ' + game.status + ')');
    const own = await h.api(attacker, 'POST', `/games/${game.json.gameId}/complete-audit`, {batchSize: 1});
    must(own.status === 200, 'the audit route does not work for the caller without a foreign id (status ' + own.status + ')');

    for (const foreignId of [victimJobId, victimLockId]) {
      const res = await h.api(attacker, 'POST', `/games/${game.json.gameId}/complete-audit`, {batchSize: 1, jobId: foreignId});
      const after = (await h.admin.collection('gameAuditJobs').doc(foreignId).get()).data() as any;
      log(`audit job id: ${foreignId.startsWith('LOCK_') ? 'lock' : 'job'} status=${res.status} owner=${after?.ownerId === victim.uid ? 'victim' : 'OTHER'} marker=${after?.marker}`);
      assert.ok(res.status >= 400, 'the foreign jobId is refused (status ' + res.status + ')');
      assert.deepEqual(after, (victimDocs as any)[foreignId], 'the victim document is untouched');
    }
  } finally {
    await h.close();
  }
});
