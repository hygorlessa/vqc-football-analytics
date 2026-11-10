/**
 * Regression: a caller who is not an active member of a team cannot attach games, snaps, special-teams snaps or clip uploads to it
 * through a client-supplied teamId. Members and the caller's own personal team keep working.
 * Gated (emulator pair on separate ports); see tests/support/securityIsolationHarness.ts for how to run.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {SECURITY_RUN, log, must, startSecurityHarness} from './support/securityIsolationHarness';

test('team id: a non-member cannot attach film records to another team', {skip: !SECURITY_RUN, timeout: 120000}, async () => {
  const h = await startSecurityHarness();
  try {
    const [member, outsider] = [await h.user('m'), await h.user('x')];
    const teamId = await h.newTeam(member, 'Sec Victim Team');
    const ownGame = await h.api(outsider, 'POST', '/games', {opponent: 'Dummy Own', date: '2026-11-09'});
    must(ownGame.status === 201 && ownGame.json?.gameId, 'the outsider could not create a game of their own (status ' + ownGame.status + ')');
    const gameId: string = ownGame.json.gameId;

    const attempts: Record<string, number> = {
      'POST /games with teamId': (await h.api(outsider, 'POST', '/games', {teamId, opponent: 'Dummy Opp', date: '2026-11-09'})).status,
      'PATCH /games/:id teamId': (await h.api(outsider, 'PATCH', `/games/${gameId}`, {teamId})).status,
      'POST /snaps with teamId': (await h.api(outsider, 'POST', '/snaps', {gameId, teamId, opponent: 'Dummy Opp'})).status,
      'POST /st-snaps with teamId': (await h.api(outsider, 'POST', '/st-snaps', {snapId: 'SNAP-x-' + h.stamp, stType: 'PUNT', teamId})).status,
      'POST /clips/initiate-resumable-upload with teamId': (await h.api(outsider, 'POST', '/clips/initiate-resumable-upload', {
        gameId, originalFilename: 'clip.mp4', mimeType: 'video/mp4', sizeBytes: 1000, teamId
      })).status
    };
    const inTeam = async (collection: string) => (await h.admin.collection(collection).where('teamId', '==', teamId).get()).docs
      .filter((d) => (d.data() as any).ownerId === outsider.uid).length;
    const stored = {games: await inTeam('games'), snaps: await inTeam('snaps'), clips: await inTeam('clips'), stSnaps: await inTeam('stSnaps')};
    log('team id: ' + JSON.stringify(attempts) + ' storedForeign=' + JSON.stringify(stored));
    for (const [what, status] of Object.entries(attempts)) assert.equal(status, 403, what + ' is refused for a non-member');
    assert.deepEqual(stored, {games: 0, snaps: 0, clips: 0, stSnaps: 0}, 'nothing was stored under the victim team');

    // What must keep working: an active member, and the caller's own personal team.
    const asMember = await h.api(member, 'POST', '/games', {teamId, opponent: 'Member Opp', date: '2026-11-09'});
    assert.equal(asMember.status, 201, 'an active member can still create a game for the team');
    const memberSnap = await h.api(member, 'POST', '/snaps', {gameId: asMember.json.gameId, teamId, opponent: 'Member Opp'});
    assert.equal(memberSnap.status, 201, 'an active member can still create a snap for the team');
    const personal = await h.api(outsider, 'POST', '/games', {teamId: 'team_' + outsider.uid, opponent: 'Personal Opp', date: '2026-11-09'});
    assert.equal(personal.status, 201, 'the caller\'s own personal team still works');
  } finally {
    await h.close();
  }
});
