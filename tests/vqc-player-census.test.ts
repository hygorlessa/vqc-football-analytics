import test from 'node:test';
import assert from 'node:assert/strict';
import { assessFormationGeometry } from '../server/football/formationRules';
import { acrossToOffenseSide, applyCensusToGeometry, compareCensuses, deriveGeometryFromCensus, facingFromDefense, normalizeOffenseCensus } from '../server/football/playerCensus';
import { FilmTaggerVertexResponseSchema } from '../server/schemas/footballSchemas';

const P = (role: string, across: string, placement: string, frameIndex = 3) => ({ role, across, placement, frameIndex });
/** An end-zone style view: the line of scrimmage runs across the screen and the defense is below it. */
const doubles = (extra: Record<string, unknown> = {}) => ({
  defenseOnScreen: 'BELOW',
  orientationEvidence: 'The defense lines up below the offensive line; QB and back stand above it',
  players: [
    P('QB', 'CENTER', 'BACKFIELD'),
    P('WR', 'SCREEN_LEFT', 'DETACHED'), P('WR', 'SCREEN_LEFT', 'DETACHED'),
    P('TE', 'SCREEN_RIGHT', 'ATTACHED'), P('WR', 'SCREEN_RIGHT', 'DETACHED'),
    P('RB', 'CENTER', 'BACKFIELD')
  ],
  ...extra
});
const threeOnScreenLeft = (defense: string) => ({
  defenseOnScreen: defense,
  orientationEvidence: 'seen on screen',
  players: [P('QB', 'CENTER', 'BACKFIELD'), P('WR', 'SCREEN_LEFT', 'DETACHED'), P('WR', 'SCREEN_LEFT', 'DETACHED'), P('TE', 'SCREEN_LEFT', 'ATTACHED'), P('WR', 'SCREEN_RIGHT', 'DETACHED'), P('RB', 'CENTER', 'BACKFIELD')]
});

test('the offense moves toward the defense, and the screen side is turned into offense-left/right in code', () => {
  assert.deepEqual(['ABOVE', 'BELOW', 'LEFT', 'RIGHT', 'UNKNOWN'].map((d) => facingFromDefense(d as never)), ['UP', 'DOWN', 'LEFT', 'RIGHT', 'UNKNOWN']);
  // behind the offense, looking at the defense
  assert.deepEqual([['UP', 'SCREEN_LEFT'], ['UP', 'SCREEN_RIGHT'], ['DOWN', 'SCREEN_LEFT'], ['DOWN', 'SCREEN_RIGHT']].map(([f, a]) => acrossToOffenseSide(a, f as never)), ['LEFT', 'RIGHT', 'RIGHT', 'LEFT']);
  assert.deepEqual([['RIGHT', 'SCREEN_TOP'], ['RIGHT', 'SCREEN_BOTTOM'], ['LEFT', 'SCREEN_TOP'], ['LEFT', 'SCREEN_BOTTOM']].map(([f, a]) => acrossToOffenseSide(a, f as never)), ['LEFT', 'RIGHT', 'RIGHT', 'LEFT']);
  assert.equal(acrossToOffenseSide('CENTER', 'UNKNOWN'), 'MIDDLE');
  assert.equal(acrossToOffenseSide('SCREEN_TOP', 'UP'), null, 'a vertical position does not fit a horizontal line');
});

test('the same three receivers are trips LEFT or trips RIGHT depending only on which way the offense faces', () => {
  const up = deriveGeometryFromCensus(normalizeOffenseCensus(threeOnScreenLeft('ABOVE'), 12)!);
  assert.deepEqual([up.patch.atSnapDistribution, up.patch.tripsSide], ['3X1', 'LEFT']);
  const down = deriveGeometryFromCensus(normalizeOffenseCensus(threeOnScreenLeft('BELOW'), 12)!);
  assert.deepEqual([down.patch.atSnapDistribution, down.patch.tripsSide], ['1X3', 'RIGHT']);
});

test('a complete census derives the counts: 2 and 2 with one back is 2x2', () => {
  const d = deriveGeometryFromCensus(normalizeOffenseCensus(doubles(), 12)!);
  assert.equal(d.usable, true);
  assert.deepEqual(
    [d.patch.atSnapDistribution, d.patch.eligibleLeft, d.patch.eligibleRight, d.patch.backfieldEligibleCount, d.patch.emptyBackfield, d.patch.tripsSide, d.facing, d.facingSource],
    ['2X2', 2, 2, 1, false, 'NONE', 'DOWN', 'AI']
  );
  // defense below: screen-right is the offense's left
  assert.deepEqual([d.patch.attachedEligibleLeft, d.patch.detachedEligibleLeft, d.patch.detachedEligibleRight], [1, 1, 2]);
});

test('a visible receiver with hidden feet still counts in a doubles census', () => {
  const raw=doubles();
  const players=raw.players.map((p,i)=>({...p,...(i===1?{imagePoint:null}:i===2?{}:{imagePoint:{x:0.2,y:0.4}})}));
  const census=normalizeOffenseCensus({...raw,players},12)!;
  assert.equal(census.players.length,raw.players.length);
  assert.equal(census.players[1].imagePoint,undefined);
  assert.equal(census.players[2].imagePoint,undefined);
  const geometry=deriveGeometryFromCensus(census);
  assert.equal(geometry.usable,true);
  assert.equal(geometry.patch.atSnapDistribution,'2X2');
  assert.equal(geometry.patch.tripsSide,'NONE');
  const native=(FilmTaggerVertexResponseSchema.properties!.offenseCensus as any).properties.players.items;
  assert.equal(native.required.includes('imagePoint'),false,'provider must allow a counted player without coordinates');
  assert.equal(native.properties.imagePoint.nullable,true);
});

test('the derived counts pass the existing geometry audit', () => {
  const d = deriveGeometryFromCensus(normalizeOffenseCensus(doubles(), 12)!);
  const geometry = { classificationMoment: 'AT_SNAP' as const, evidenceFrameIndices: [3], confidence: 'HIGH' as const, notes: [], bunchSide: 'NONE', stackSide: 'NONE', nubSide: 'NONE', presentation: 'NORMAL', ...d.patch };
  assert.equal(assessFormationGeometry(geometry as never).classifiable, true);
});

test('a coach direction overrides the model, and one that does not fit the listed positions is refused', () => {
  const census = normalizeOffenseCensus(threeOnScreenLeft('ABOVE'), 12)!;
  const coach = deriveGeometryFromCensus(census, 'DOWN');
  assert.deepEqual([coach.patch.atSnapDistribution, coach.facing, coach.facingSource], ['1X3', 'DOWN', 'COACH']);
  const wrongAxis = deriveGeometryFromCensus(census, 'RIGHT');
  assert.equal(wrongAxis.usable, false);
  assert.ok(wrongAxis.issues.includes('CENSUS_AXIS_CONFLICT_WITH_COACH_DIRECTION'));
});

test('without a visible reason for where the defense is, direction is unknown: only a symmetric split is used', () => {
  for (const patch of [{ orientationEvidence: '' }, { defenseOnScreen: 'AROUND' }, { defenseOnScreen: 'UNKNOWN' }]) {
    const census = normalizeOffenseCensus(doubles(patch), 12)!;
    assert.equal(census.defenseOnScreen, 'UNKNOWN');
    const d = deriveGeometryFromCensus(census);
    assert.equal(d.usable, true, '2 and 2 is the same whichever way the offense faces');
    assert.equal(d.patch.tripsSide, 'UNKNOWN');
  }
  const uneven = deriveGeometryFromCensus(normalizeOffenseCensus(threeOnScreenLeft('UNKNOWN'), 12)!);
  assert.equal(uneven.usable, false, '3 and 1 cannot be assigned to a side');
  assert.ok(uneven.issues[0].startsWith('CENSUS_OFFENSE_DIRECTION_UNKNOWN'));
});

test('a census that does not account for five eligibles exactly once is not used', () => {
  const four = doubles({ players: doubles().players.slice(0, 5) });
  const d = deriveGeometryFromCensus(normalizeOffenseCensus(four, 12)!);
  assert.equal(d.usable, false);
  assert.deepEqual(d.patch, {});
  assert.ok(d.issues[0].startsWith('CENSUS_ELIGIBLE_TOTAL_'));
  const six = doubles({ players: [...doubles().players, P('WR', 'SCREEN_LEFT', 'DETACHED')] });
  assert.equal(deriveGeometryFromCensus(normalizeOffenseCensus(six, 12)!).usable, false);
});

test('one invalid entry drops the whole census, including a position that contradicts the axis', () => {
  const bad = (i: number, patch: object) => doubles({ players: doubles().players.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  for (const patch of [{ role: 'CB' }, { across: 'UP' }, { placement: 'SLOT' }, { frameIndex: 40 }, { frameIndex: -1 }, { frameIndex: 1.5 }, { across: 'CENTER', placement: 'DETACHED' }, { across: 'SCREEN_TOP' }]) {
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
  assert.equal(out.facing, 'DOWN');
  // direction unknown caps confidence; an unusable or missing census keeps the stated geometry untouched
  const unknown = applyCensusToGeometry(stated, normalizeOffenseCensus(doubles({ orientationEvidence: '' }), 12)!);
  assert.equal(unknown.geometry.confidence, 'MEDIUM');
  assert.equal(applyCensusToGeometry(stated, null).geometry, stated);
  const broken = applyCensusToGeometry(stated, normalizeOffenseCensus(doubles({ players: doubles().players.slice(0, 4) }), 12)!);
  assert.equal(broken.applied, false);
  assert.equal(broken.geometry, stated);
  assert.ok(broken.notes[0].startsWith('CENSUS_UNUSED'));
});

test('two censuses are compared in screen terms, naming where they differ', () => {
  const a = normalizeOffenseCensus(doubles(), 12)!;
  const b = normalizeOffenseCensus({
    ...doubles(),
    players: [P('QB', 'CENTER', 'BACKFIELD'), P('WR', 'SCREEN_LEFT', 'DETACHED'), P('WR', 'SCREEN_RIGHT', 'DETACHED'), P('TE', 'SCREEN_RIGHT', 'ATTACHED'), P('WR', 'SCREEN_RIGHT', 'DETACHED'), P('RB', 'CENTER', 'BACKFIELD')]
  }, 12)!;
  assert.deepEqual(compareCensuses(a, b, 'Tagger', 'Verifier'), ['SCREEN_LEFT/DETACHED: Tagger 2 vs Verifier 1', 'SCREEN_RIGHT/DETACHED: Tagger 1 vs Verifier 2']);
  assert.deepEqual(compareCensuses(a, a), []);
  const other = normalizeOffenseCensus(doubles({ defenseOnScreen: 'ABOVE' }), 12)!;
  assert.deepEqual(compareCensuses(a, other, 'T', 'V'), ['DEFENSE_ON_SCREEN: T BELOW vs V ABOVE']);
});
