/**
 * Regression: an ownership transfer that was already accepted is terminal and cannot be replayed to retake the team.
 * Scenario: A creates t1 to B, B accepts, B creates t2 back to A, A accepts, then B replays t1.
 * Gated (emulator pair on separate ports); see tests/support/securityIsolationHarness.ts for how to run.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {SECURITY_RUN, log, must, startSecurityHarness} from './support/securityIsolationHarness';

test('ownership transfer: an already accepted transfer cannot be replayed to retake the team', {skip: !SECURITY_RUN, timeout: 120000}, async () => {
  const h = await startSecurityHarness();
  try {
    const [a, b] = [await h.user('a'), await h.user('b')];
    const teamId = await h.newTeam(a, 'Sec Transfer Team');
    await h.admin.collection('teams').doc(teamId).collection('memberships').doc(b.uid).set({
      membershipId: 'MEM-' + teamId + '-' + b.uid, teamId, userId: b.uid, email: 'b@example.test', role: 'COORDINATOR', status: 'ACTIVE', joinedAt: new Date().toISOString()
    });
    const t1 = await h.api(a, 'POST', `/teams/${teamId}/ownership-transfers`, {targetUserId: b.uid});
    must(t1.status === 201, 'A could not create transfer t1 (status ' + t1.status + ')');
    const accept1 = await h.api(b, 'POST', `/ownership-transfers/${t1.json.transferId}/accept`);
    must(accept1.status === 200 && accept1.json.masterUserId === b.uid, 'B could not accept t1');
    const repeat = await h.api(b, 'POST', `/ownership-transfers/${t1.json.transferId}/accept`);
    assert.equal(repeat.status, 200, 'a repeat accept by the CURRENT master stays idempotent');
    const t2 = await h.api(b, 'POST', `/teams/${teamId}/ownership-transfers`, {targetUserId: a.uid});
    must(t2.status === 201, 'B could not create transfer t2 back to A (status ' + t2.status + ')');
    const accept2 = await h.api(a, 'POST', `/ownership-transfers/${t2.json.transferId}/accept`);
    must(accept2.status === 200 && accept2.json.masterUserId === a.uid, 'A could not accept t2');

    const replay = await h.api(b, 'POST', `/ownership-transfers/${t1.json.transferId}/accept`);
    const team: any = (await h.admin.collection('teams').doc(teamId).get()).data();
    const members = await h.admin.collection('teams').doc(teamId).collection('memberships').get();
    const role = (uid: string) => (members.docs.find((d) => d.id === uid)?.data() as any)?.role;
    log(`transfer replay: status=${replay.status} master=${team.masterUserId === a.uid ? 'A' : 'B'} roleA=${role(a.uid)} roleB=${role(b.uid)}`);
    assert.equal(replay.status, 403, 'the replay of an accepted transfer is refused');
    assert.equal(team.masterUserId, a.uid, 'the master stays with A');
    assert.equal(role(a.uid), 'HEAD_COACH');
    assert.equal(role(b.uid), 'COORDINATOR');
  } finally {
    await h.close();
  }
});
