import test from 'node:test';
import assert from 'node:assert/strict';
import { acrossToOffenseSide, deriveGeometryFromCensus, normalizeOffenseCensus, resolveFacing } from '../server/football/playerCensus';
import { normalizeDefensiveAlignment } from '../server/football/defensiveAlignment';

/**
 * Shape of a real Film Tagger answer (gemini-4-hydrogen, end-zone view, 2026-11-17): the census lists the full offensive
 * line, including the center as CENTER/ATTACHED. That entry used to make the whole census invalid, so the formation text was
 * right but nothing reached the 2D field. Only the structure is kept here; no media, names or identifiers.
 */
const P = (role: string, across: string, placement: string) => ({ role, across, placement, frameIndex: 4 });
const census = {
  defenseOnScreen: 'BELOW',
  orientationEvidence: 'Offensive line with QB and RB behind it toward the top of the screen; the defense is aligned below the line of scrimmage.',
  players: [
    P('OL', 'SCREEN_LEFT', 'ATTACHED'), P('OL', 'SCREEN_LEFT', 'ATTACHED'), P('OL', 'CENTER', 'ATTACHED'),
    P('OL', 'SCREEN_RIGHT', 'ATTACHED'), P('OL', 'SCREEN_RIGHT', 'ATTACHED'),
    P('QB', 'CENTER', 'BACKFIELD'), P('RB', 'SCREEN_RIGHT', 'BACKFIELD'),
    P('WR', 'SCREEN_LEFT', 'DETACHED'), P('WR', 'SCREEN_LEFT', 'DETACHED'), P('WR', 'SCREEN_RIGHT', 'DETACHED'), P('WR', 'SCREEN_RIGHT', 'DETACHED')
  ]
};
const alignment = {
  nickelSide: 'SCREEN_RIGHT',
  dl: [{ side: 'SCREEN_LEFT', technique: '5' }, { side: 'SCREEN_LEFT', technique: '3' }, { side: 'SCREEN_RIGHT', technique: '1' }, { side: 'SCREEN_RIGHT', technique: '5' }],
  linebackers: [{ side: 'SCREEN_LEFT', depth: 'MID' }, { side: 'SCREEN_RIGHT', depth: 'MID' }],
  evidenceFrameIndices: [1, 2, 3],
  confidence: 'MEDIUM'
};

test('a census that lists the center on the center line is valid', () => {
  const c = normalizeOffenseCensus(census, 12);
  assert.ok(c, 'the center OL must not invalidate the census');
  assert.equal(c!.players.length, 11);
});

test('an eligible that is not in the backfield is still never on the center line', () => {
  const bad = { ...census, players: [...census.players.slice(0, 7), P('WR', 'CENTER', 'DETACHED'), ...census.players.slice(8)] };
  assert.equal(normalizeOffenseCensus(bad, 12), null);
});

test('the real census gives 2x2, offense moving down, and the back on the offense left', () => {
  const c = normalizeOffenseCensus(census, 12)!;
  assert.equal(resolveFacing(c).facing, 'DOWN');
  const d = deriveGeometryFromCensus(c);
  assert.equal(d.usable, true);
  assert.deepEqual([d.patch.atSnapDistribution, d.patch.eligibleLeft, d.patch.eligibleRight, d.patch.backfieldEligibleCount], ['2X2', 2, 2, 1]);
  // defense below: screen-right is the offense's left, which matches the "shotgun offset left" back
  assert.equal(acrossToOffenseSide('SCREEN_RIGHT', 'DOWN'), 'LEFT');
});

test('the real defensive alignment is turned into the offense left/right once the direction is known', () => {
  const facing = resolveFacing(normalizeOffenseCensus(census, 12)!).facing;
  const a = normalizeDefensiveAlignment(alignment, {
    evidenceVersion: 2, analysisRunId: 'RUN-X', front: 'EVEN', defensivePersonnel: '4-2-5 NICKEL', frameCount: 12,
    resolveSide: (v) => acrossToOffenseSide(v, facing)
  })!;
  assert.ok(a, 'the alignment must survive');
  assert.equal(a.nickelSide, 'LEFT');
  assert.deepEqual(a.dl.map((x) => `${x.side}${x.technique}`), ['RIGHT5', 'RIGHT3', 'LEFT1', 'LEFT5']);
  assert.deepEqual(a.linebackers.map((x) => x.side), ['RIGHT', 'LEFT']);
});
