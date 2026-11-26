import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { liveFormationTendency, toLiveTendencyRows, distanceBucket, type LiveTendencyRow } from '../server/analytics/liveFormationTendency';
import { createUnanalyzedSnap, type SnapMaster } from '../server/types/football';

const row = (snapId: string, playType: 'RUN' | 'PASS', down: number | null = 1, distance: number | null = 10, formationFamily = 'TRIPS'): LiveTendencyRow =>
  ({ snapId, formationFamily, down, distance, playType });

describe('live formation tendency', () => {
  test('counts run and pass for the tagged formation with its own denominator', () => {
    const rows = [row('a', 'RUN'), row('b', 'PASS'), row('c', 'PASS'), row('d', 'PASS'), row('x', 'RUN', 1, 10, 'DOUBLES')];
    const r = liveFormationTendency(rows, { formationFamily: 'trips' });
    assert.deepEqual({ scope: r.scope, sample: r.sample, run: r.run, pass: r.pass, runPct: r.runPct, passPct: r.passPct, smallSample: r.smallSample },
      { scope: 'FORMATION', sample: 4, run: 1, pass: 3, runPct: 25, passPct: 75, smallSample: false });
    assert.deepEqual(r.supportingSnapIds, ['a', 'b', 'c', 'd']);
  });

  test('narrows to down and distance when that sample is large enough', () => {
    const rows = [row('a', 'PASS', 3, 8), row('b', 'PASS', 3, 9), row('c', 'RUN', 3, 12), row('d', 'RUN', 3, 2), row('e', 'RUN', 1, 10)];
    const r = liveFormationTendency(rows, { formationFamily: 'TRIPS', down: 3, distance: 'LONG' });
    assert.equal(r.scope, 'SITUATION');
    assert.equal(r.sample, 3);
    assert.equal(r.passPct, 67);
  });

  test('widens and says so when the situation sample is too small', () => {
    const rows = [row('a', 'PASS', 3, 8), row('b', 'RUN', 3, 2), row('c', 'RUN', 3, 1), row('d', 'RUN', 1, 10)];
    assert.equal(liveFormationTendency(rows, { formationFamily: 'TRIPS', down: 3, distance: 'LONG' }).scope, 'DOWN');
    assert.equal(liveFormationTendency(rows, { formationFamily: 'TRIPS', down: 2 }).scope, 'FORMATION');
  });

  test('flags a small sample and shows no rate when there is no snap', () => {
    const small = liveFormationTendency([row('a', 'RUN')], { formationFamily: 'TRIPS' });
    assert.equal(small.smallSample, true);
    assert.equal(small.sample, 1);
    const empty = liveFormationTendency([row('a', 'RUN')], { formationFamily: 'BUNCH' });
    assert.deepEqual({ sample: empty.sample, runPct: empty.runPct, passPct: empty.passPct, smallSample: empty.smallSample },
      { sample: 0, runPct: null, passPct: null, smallSample: true });
  });

  test('a snap with unknown distance never counts toward a distance bucket', () => {
    const rows = [row('a', 'PASS', 3, null), row('b', 'PASS', 3, null), row('c', 'PASS', 3, null)];
    assert.equal(liveFormationTendency(rows, { formationFamily: 'TRIPS', down: 3, distance: 'LONG' }).scope, 'DOWN');
  });

  test('distance buckets', () => {
    assert.deepEqual([1, 3, 4, 6, 7, 15].map(distanceBucket), ['SHORT', 'SHORT', 'MEDIUM', 'MEDIUM', 'LONG', 'LONG']);
  });

  test('rows keep only audited run or pass snaps', () => {
    const snap = (o: Partial<SnapMaster>): SnapMaster => ({
      ...createUnanalyzedSnap({ snapId: 'S', gameId: 'G', ownerId: 'o', teamId: 't', opponent: 'X', clipFile: 'c.mp4', targetUnit: 'DEFENSE', quarter: 1, clock: '12:00', down: 2, distance: 5, hash: 'M', yardLine: 25 }),
      playType: 'RUN', formationFamily: 'Trips', qcStatus: 'VALIDATED', auditVerified: true, useInAnalytics: 'YES', ...o
    });
    const rows = toLiveTendencyRows([
      snap({ snapId: 'ok' }),
      snap({ snapId: 'unverified', auditVerified: false }),
      snap({ snapId: 'excluded', useInAnalytics: 'NO' }),
      snap({ snapId: 'pending', qcStatus: 'UPLOADED' }),
      snap({ snapId: 'punt', playType: 'UNKNOWN' })
    ]);
    assert.deepEqual(rows, [{ snapId: 'ok', formationFamily: 'TRIPS', down: 2, distance: 5, playType: 'RUN' }]);
  });
});
