/**
 * Regression: a path-like opponentId cannot plant a membership-shaped document that GET /me/teams trusts.
 * A valid opponent can still be created, with a generated id and with a plain client id.
 * Gated (emulator pair on separate ports); see tests/support/securityIsolationHarness.ts for how to run.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {SECURITY_RUN, log, must, startSecurityHarness} from './support/securityIsolationHarness';

test('opponent id: a path-like opponentId cannot forge a membership that /me/teams trusts', {skip: !SECURITY_RUN, timeout: 120000}, async () => {
  const h = await startSecurityHarness();
  try {
    const [member, attacker] = [await h.user('m'), await h.user('x')];
    const teamId = await h.newTeam(member, 'Sec Forge Team');
    const forgedId = `sec-forge-${h.stamp}/memberships/forged`;
    const forged = await h.api(attacker, 'POST', '/opponents', {
      opponentId: forgedId, userId: attacker.uid, teamId, role: 'HEAD_COACH', status: 'ACTIVE', email: 'x@example.test', name: 'Dummy'
    });
    const mine = await h.api(attacker, 'GET', '/me/teams');
    must(mine.status === 200 && Array.isArray(mine.json), 'GET /me/teams did not answer (status ' + mine.status + ')');
    const sees = mine.json.some((entry: any) => entry?.team?.teamId === teamId);
    const planted = (await h.admin.doc('opponents/' + forgedId).get()).exists;
    log(`opponent id: forgedStatus=${forged.status} attackerSeesVictimTeam=${sees} documentPlanted=${planted}`);
    assert.equal(forged.status, 400, 'the path-like opponentId is refused');
    assert.equal(planted, false, 'no nested document was written');
    assert.equal(sees, false, '/me/teams does not return a team the caller is not a member of');

    const generated = await h.api(attacker, 'POST', '/opponents', {name: 'Plain Opp', abbreviation: 'PLN', conference: 'X', season: '2026', notes: '', gamesCount: 0, totalSnaps: 0});
    assert.equal(generated.status, 201, 'an opponent without an id still gets a generated id');
    assert.match(generated.json.opponentId, /^OPP-/);
    const chosen = await h.api(attacker, 'POST', '/opponents', {opponentId: 'plain-id-' + h.stamp, name: 'Chosen Id', abbreviation: 'CHS'});
    assert.equal(chosen.status, 201, 'a plain single-segment client id is still accepted');
  } finally {
    await h.close();
  }
});
