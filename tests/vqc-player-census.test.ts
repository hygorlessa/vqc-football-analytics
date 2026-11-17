import test from 'node:test';
import assert from 'node:assert/strict';
import { assessFormationGeometry } from '../server/football/formationRules';
import { applyCensusToGeometry, compareCensuses, deriveGeometryFromCensus, normalizeOffenseCensus } from '../server/football/playerCensus';

const P = (role: string, side: string, placement: string, frameIndex = 3) => ({ role, side, placement, frameIndex });
const doubles = (extra: Record<string, unknown> = {}) => ({
  offenseFacing: 'SCREEN_UP',
  facingEvidence: 'QB and RB stand below the line, defense above it',
  players: [
    P('QB', 'MIDDLE', 'BACKFIELD'),
    P('WR', 'LEFT', 'DETACHED'), P('WR', 'LEFT', 'DETACHED'),
    P('TE', 'RIGHT', 'ATTACHED'), P('WR', 'RIGHT', 'DETACHED'),
    P('RB', 'LEFT', 'BACKFIELD')
  ],
  ...extra
});

test('a complete census derives the counts: 2 left, 2 right, 1 back is 2x2', () => {
  const census = normalizeOffenseCensus(doubles(), 12)!;
  const d = deriveGeometryFromCensus(census);
  assert.equal(d.usable, true);
  assert.deepEqual(
    [d.patch.atSnapDistribution, d.patch.eligibleLeft, d.patch.eligibleRight, d.patch.backfieldEligibleCount, d.patch.emptyBackfield, d.patch.tripsSide],
    ['2X2', 2, 2, 1, false, 'NONE']
  );
  assert.deepEqual([d.patch.attachedEligibleRight, d.patch.detachedEligibleRight, d.patch.detachedEligibleLeft], [1, 1, 2]);
});

test('the derived counts pass the existing geometry audit', () => {
  const d = deriveGeometryFromCensus(normalizeOffenseCensus(doubles(), 12)!);
  const geometry = { classificationMoment: 'AT_SNAP' as const, evidenceFrameIndices: [3], confidence: 'HIGH' as const, notes: [], bunchSide: 'NONE', stackSide: 'NONE', nubSide: 'NONE', presentation: 'NORMAL', ...d.patch };
  assert.equal(assessFormationGeometry(geometry as never).classifiable, true);
});

test('trips are derived from the players, with the side following the three', () => {
  const trips = (side: string, other: string) => ({
    ...doubles(),
    players: [P('QB', 'MIDDLE', 'BACKFIELD'), P('WR', side, 'DETACHED'), P('WR', side, 'DETACHED'), P('TE', side, 'ATTACHED'), P('WR', other, 'DETACHED'), P('RB', 'MIDDLE', 'BACKFIELD')]
  });
  const right = deriveGeometryFromCensus(normalizeOffenseCensus(trips('RIGHT', 'LEFT'), 12)!);
  assert.deepEqual([right.patch.atSnapDistribution, right.patch.tripsSide], ['1X3', 'RIGHT']);
  const left = deriveGeometryFromCensus(normalizeOffenseCensus(trips('LEFT', 'RIGHT'), 12)!);
  assert.deepEqual([left.patch.atSnapDistribution, left.patch.tripsSide], ['3X1', 'LEFT']);
});

test('without a visible reason for the direction, left/right is not established', () => {
  for (const patch of [{ facingEvidence: '' }, { offenseFacing: 'SIDEWAYS' }, { offenseFacing: 'UNKNOWN' }]) {
    const census = normalizeOffenseCensus(doubles(patch), 12)!;
    assert.equal(census.offenseFacing, 'UNKNOWN');
    const d = deriveGeometryFromCensus(census);
    assert.equal(d.usable, true, 'the unordered counts are still reliable');
    assert.equal(d.patch.tripsSide, 'UNKNOWN');
    assert.ok(d.issues.some((i) => i.startsWith('CENSUS_OFFENSE_FACING_UNKNOWN')));
  }
});

test('a census that does not account for five eligibles exactly once is not used', () => {
  const four = doubles({ players: doubles().players.slice(0, 5) });
  const d = deriveGeometryFromCensus(normalizeOffenseCensus(four, 12)!);
  assert.equal(d.usable, false);
  assert.deepEqual(d.patch, {});
  assert.ok(d.issues[0].startsWith('CENSUS_ELIGIBLE_TOTAL_'));
  const six = doubles({ players: [...doubles().players, P('WR', 'LEFT', 'DETACHED')] });
  assert.equal(deriveGeometryFromCensus(normalizeOffenseCensus(six, 12)!).usable, false);
});

test('one invalid entry drops the whole census', () => {
  const bad = (i: number, patch: object) => doubles({ players: doubles().players.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  for (const patch of [{ role: 'CB' }, { side: 'UP' }, { placement: 'SLOT' }, { frameIndex: 40 }, { frameIndex: -1 }, { frameIndex: 1.5 }, { side: 'MIDDLE', placement: 'DETACHED' }]) {
    assert.equal(normalizeOffenseCensus(bad(1, patch), 12), null, JSON.stringify(patch));
  }
  for (const raw of [null, undefined, 'x', {}, { players: [] }, { players: 'x' }]) assert.equal(normalizeOffenseCensus(raw, 12), null);
});

test('the counts come from the listed players: a wrong stated summary is overridden and said so', () => {
  const stated = {
    classificationMoment: 'AT_SNAP' as const, atSnapDistribution: '1X3' as const, eligibleLeft: 1, eligibleRight: 3, backfieldEligibleCount: 1,
    attachedEligibleLeft: 0, attachedEligibleRight: 0, detachedEligibleLeft: 1, detachedEligibleRight: 3, emptyBackfield: false,
    tripsSide: 'RIGHT' as const, bunchSide: 'NONE' as const, stackSide: 'NONE' as const, nubSide: 'NONE' as const, presentation: 'NORMAL' as const,
    evidenceFrameIndices: [4], confidence: 'HIGH' as const, notes: ['model summary']
  };
  const out = applyCensusToGeometry(stated, normalizeOffenseCensus(doubles(), 12)!);
  assert.equal(out.applied, true);
  assert.deepEqual([out.geometry.atSnapDistribution, out.geometry.eligibleLeft, out.geometry.eligibleRight, out.geometry.tripsSide], ['2X2', 2, 2, 'NONE']);
  assert.ok(out.overridden.includes('atSnapDistribution') && out.overridden.includes('tripsSide'));
  assert.ok(out.geometry.notes[0] === 'model summary' && out.geometry.notes.some((n) => n.startsWith('CENSUS_OVERRODE_STATED_COUNTS')));
  assert.equal(out.geometry.confidence, 'HIGH');
  // facing unknown caps confidence; an unusable or missing census keeps the stated geometry untouched
  const unknownFacing = applyCensusToGeometry(stated, normalizeOffenseCensus(doubles({ facingEvidence: '' }), 12)!);
  assert.equal(unknownFacing.geometry.confidence, 'MEDIUM');
  assert.equal(applyCensusToGeometry(stated, null).geometry, stated);
  const broken = applyCensusToGeometry(stated, normalizeOffenseCensus(doubles({ players: doubles().players.slice(0, 4) }), 12)!);
  assert.equal(broken.applied, false);
  assert.equal(broken.geometry, stated);
  assert.ok(broken.notes[0].startsWith('CENSUS_UNUSED'));
});

test('two censuses are compared player by player, naming where they differ', () => {
  const a = normalizeOffenseCensus(doubles(), 12)!;
  const b = normalizeOffenseCensus({
    ...doubles(),
    players: [P('QB', 'MIDDLE', 'BACKFIELD'), P('WR', 'LEFT', 'DETACHED'), P('WR', 'RIGHT', 'DETACHED'), P('TE', 'RIGHT', 'ATTACHED'), P('WR', 'RIGHT', 'DETACHED'), P('RB', 'LEFT', 'BACKFIELD')]
  }, 12)!;
  assert.deepEqual(compareCensuses(a, b, 'Tagger', 'Verifier'), ['LEFT/DETACHED: Tagger 2 vs Verifier 1', 'RIGHT/DETACHED: Tagger 1 vs Verifier 2']);
  assert.deepEqual(compareCensuses(a, a), []);
  const flipped = normalizeOffenseCensus(doubles({ offenseFacing: 'SCREEN_DOWN' }), 12)!;
  assert.deepEqual(compareCensuses(a, flipped, 'T', 'V'), ['FACING: T SCREEN_UP vs V SCREEN_DOWN']);
});
