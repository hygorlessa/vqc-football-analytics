/**
 * Regression: POST /api/opponents does not store a client-supplied teamId for a team the caller does not belong to.
 * Members and the caller's own personal team keep working. Same rule as the other write routes (callerMayUseTeam).
 * Gated (emulator pair on separate ports); see tests/support/securityIsolationHarness.ts for how to run.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {SECURITY_RUN, log, startSecurityHarness} from './support/securityIsolationHarness';

test('opponent team id: a non-member cannot attach an opponent to another team', {skip: !SECURITY_RUN, timeout: 120000}, async () => {
  const h = await startSecurityHarness();
  try {
    const [member, outsider] = [await h.user('m'), await h.user('x')];
    const teamId = await h.newTeam(member, 'Sec Opponent Team');
    const body = (name: string, extra: Record<string, unknown> = {}) => ({name, abbreviation: 'SEC', conference: 'X', season: '2026', notes: '', gamesCount: 0, totalSnaps: 0, ...extra});

    const foreign = await h.api(outsider, 'POST', '/opponents', body('Foreign Opp', {teamId}));
    const stored = (await h.admin.collection('opponents').where('teamId', '==', teamId).get()).docs.filter((d) => (d.data() as any).ownerId === outsider.uid).length;
    log(`opponent team id: outsiderStatus=${foreign.status} storedForeign=${stored}`);
    assert.equal(foreign.status, 403, 'a non-member is refused');
    assert.equal(stored, 0, 'nothing was stored under the victim team');

    const nonString = await h.api(outsider, 'POST', '/opponents', body('Bad Type', {teamId: {$ne: null}}));
    assert.equal(nonString.status, 400, 'a non-string teamId is a bad request');

    assert.equal((await h.api(member, 'POST', '/opponents', body('Member Opp', {teamId}))).status, 201, 'an active member can still create an opponent for the team');
    assert.equal((await h.api(outsider, 'POST', '/opponents', body('Personal Opp', {teamId: 'team_' + outsider.uid}))).status, 201, 'the caller\'s own personal team still works');
    assert.equal((await h.api(outsider, 'POST', '/opponents', body('No Team Opp'))).status, 201, 'an opponent without a teamId still works');
  } finally {
    await h.close();
  }
});
