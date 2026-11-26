import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFormationTiebreak } from '../server/football/formationTiebreak';
import type { FormationGeometry } from '../server/types/football';

const geo = (left: number, right: number, backs: number): FormationGeometry => ({
  eligibleLeft: left, eligibleRight: right, detachedEligibleLeft: left, detachedEligibleRight: right,
  attachedEligibleLeft: 0, attachedEligibleRight: 0, backfieldEligibleCount: backs, emptyBackfield: backs === 0,
  atSnapDistribution: `${Math.max(left, right)}X${Math.min(left, right)}`, preMotionDistribution: 'UNKNOWN', classificationMoment: 'AT_SNAP',
  tripsSide: 'NONE', bunchSide: 'NONE', stackSide: 'NONE', nubSide: 'NONE', presentation: 'NORMAL', evidenceFrameIndices: [8], notes: [], confidence: 'HIGH'
} as unknown as FormationGeometry);

const tagger = geo(4, 1, 0); // "EMPTY 4x1"
const verifier = geo(2, 2, 1); // "DOUBLES 2x2" with a back
const labels = { taggerLabel: '"EMPTY 4X1"', verifierLabel: '"DOUBLES / 2x2"' };

test('a third read that agrees with the verifier makes the verifier reading stand (2 of 3)', () => {
  const r = resolveFormationTiebreak({ tagger, verifier, third: { geometry: geo(2, 2, 1), modelStatus: 'VERIFIED' }, ...labels });
  assert.equal(r.winner, 'VERIFIER');
  assert.match(r.issues[0], /FORMATION_TIEBREAK: .*agrees with the verifier .*not with the Film Tagger/);
});

test('a third read that agrees with the Film Tagger makes the Film Tagger reading stand (2 of 3)', () => {
  const r = resolveFormationTiebreak({ tagger, verifier, third: { geometry: geo(4, 1, 0), modelStatus: 'VERIFIED' }, ...labels });
  assert.equal(r.winner, 'TAGGER');
  assert.match(r.issues[0], /agrees with the Film Tagger .*not with the verifier/);
});

test('three different readings, or a third read that is not conclusive, decide nothing', () => {
  const different = resolveFormationTiebreak({ tagger, verifier, third: { geometry: geo(3, 1, 1), modelStatus: 'VERIFIED' }, ...labels });
  assert.equal(different.winner, 'NONE');
  assert.match(different.issues[0], /the coach decides/);
  const low = resolveFormationTiebreak({ tagger, verifier, third: { geometry: { ...geo(2, 2, 1), confidence: 'LOW' } as FormationGeometry, modelStatus: 'VERIFIED' }, ...labels });
  assert.equal(low.winner, 'NONE', 'an agreeing but low-confidence read is not a majority');
});

test('a third read that did not run leaves the disagreement with the coach and says why', () => {
  const r = resolveFormationTiebreak({ tagger, verifier, third: null, error: 'VQC_VERTEX_GLOBAL_OPERATOR_BUDGET_EXHAUSTED', ...labels });
  assert.equal(r.winner, 'NONE');
  assert.match(r.issues[0], /FORMATION_TIEBREAK_UNAVAILABLE.*BUDGET_EXHAUSTED/);
});
