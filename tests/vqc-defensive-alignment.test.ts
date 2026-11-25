import test from 'node:test';
import assert from 'node:assert/strict';
import { isAlignmentCurrent, normalizeDefensiveAlignment, parseDefensivePersonnelCounts } from '../server/football/defensiveAlignment';

const ctx = { evidenceVersion: 2, analysisRunId: 'RUN-1', front: 'EVEN', defensivePersonnel: '4-2-5 NICKEL', frameCount: 12 };
const good = {
  nickelSide: 'LEFT',
  dl: [{ side: 'LEFT', technique: '5' }, { side: 'LEFT', technique: '3' }, { side: 'RIGHT', technique: '3' }, { side: 'RIGHT', technique: '5' }],
  linebackers: [{ side: 'LEFT', depth: 'MID' }, { side: 'RIGHT', depth: 'MID' }],
  evidenceFrameIndices: [1, 2, 2, 3],
  confidence: 'HIGH'
};

test('a complete reading for a 4-2-5 is kept, as a hypothesis tied to this evidence and these labels', () => {
  const r = normalizeDefensiveAlignment(good, ctx)!;
  assert.equal(r.source, 'AI_HYPOTHESIS');
  assert.equal(r.nickelSide, 'LEFT');
  assert.equal(r.dl.length, 4);
  assert.equal(r.linebackers.length, 2);
  assert.deepEqual(r.evidenceFrameIndices, [1, 2, 3], 'sorted and deduplicated');
  assert.deepEqual([r.evidenceVersion, r.analysisRunId, r.front, r.defensivePersonnel], [2, 'RUN-1', 'EVEN', '4-2-5 NICKEL']);
});

test('no evidence, no alignment: frames must exist and be among those sent', () => {
  for (const frames of [[], undefined, [40], [-1], [1.5], ['2']]) {
    assert.equal(normalizeDefensiveAlignment({ ...good, evidenceFrameIndices: frames }, ctx), null, JSON.stringify(frames));
  }
  assert.deepEqual(normalizeDefensiveAlignment({ ...good, evidenceFrameIndices: [0, 99, 11] }, ctx)!.evidenceFrameIndices, [0, 11]);
  for (const bad of [null, undefined, 'x', 5, []]) assert.equal(normalizeDefensiveAlignment(bad, ctx), null);
});

test('the nickel side has to agree with the defensive personnel', () => {
  assert.equal(normalizeDefensiveAlignment({ ...good, nickelSide: 'NONE' }, ctx)!.nickelSide, 'UNKNOWN', 'a 4-2-5 has a nickel');
  const base = { ...ctx, defensivePersonnel: '4-3 BASE' };
  const four3 = { ...good, nickelSide: 'RIGHT', linebackers: [{ side: 'LEFT', depth: 'MID' }, { side: 'MIDDLE', depth: 'MID' }, { side: 'RIGHT', depth: 'MID' }] };
  assert.equal(normalizeDefensiveAlignment(four3, base)!.nickelSide, 'UNKNOWN', 'a 4-3 base has none');
  assert.equal(normalizeDefensiveAlignment({ ...four3, nickelSide: 'NONE' }, base)!.nickelSide, 'NONE');
  assert.equal(normalizeDefensiveAlignment({ ...good, nickelSide: 'MIDDLE' }, ctx)!.nickelSide, 'UNKNOWN');
});

test('visible groups are preserved as partial evidence and never completed or trimmed', () => {
  const three = normalizeDefensiveAlignment({ ...good, dl: good.dl.slice(0, 3) }, ctx)!;
  assert.equal(three.dl.length, 3, 'visible DL stay available as partial evidence');
  assert.equal(three.nickelSide, 'LEFT', 'the other groups are kept');
  assert.equal(three.linebackers.length, 2);
  assert.deepEqual(normalizeDefensiveAlignment({ ...good, linebackers: [{ side: 'LEFT', depth: 'MID' }] }, ctx)!.linebackers, [{ side: 'LEFT', depth: 'MID' }]);
  const tooMany = { ...good, dl: Array.from({ length: 7 }, () => ({ side: 'LEFT', technique: '3' })) };
  assert.deepEqual(normalizeDefensiveAlignment(tooMany, ctx)!.dl, []);
});

test('one invalid entry invalidates its group: techniques and sides are checked together', () => {
  const bad = (i: number, patch: object) => ({ ...good, dl: good.dl.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  for (const patch of [{ technique: '8' }, { technique: 'X' }, { side: 'UP' }, { side: 'MIDDLE' }]) {
    assert.deepEqual(normalizeDefensiveAlignment(bad(1, patch), ctx)!.dl, [], JSON.stringify(patch));
  }
  // the nose is the only technique that sits in the middle
  const nose = { ...good, nickelSide: 'NONE', defensivePersonnel: '3-4 BASE', dl: [{ side: 'LEFT', technique: '5' }, { side: 'MIDDLE', technique: '0' }, { side: 'RIGHT', technique: '5' }] };
  assert.equal(normalizeDefensiveAlignment(nose, { ...ctx, defensivePersonnel: '3-4 BASE' })!.dl.length, 3);
  assert.deepEqual(normalizeDefensiveAlignment({ ...nose, dl: [{ side: 'LEFT', technique: '0' }, ...nose.dl.slice(1)] }, { ...ctx, defensivePersonnel: '3-4 BASE' })!.dl, []);
  assert.deepEqual(normalizeDefensiveAlignment({ ...good, linebackers: [{ side: 'LEFT', depth: 'FAR' }, { side: 'RIGHT', depth: 'MID' }] }, ctx)!.linebackers, []);
  assert.equal(normalizeDefensiveAlignment({ ...good, dl: [null, 5, 'x', {}] }, ctx)!.dl.length, 0);
});

test('nothing usable means no alignment at all', () => {
  assert.equal(normalizeDefensiveAlignment({ nickelSide: 'UNKNOWN', dl: [], linebackers: [], evidenceFrameIndices: [1] }, ctx), null);
  assert.equal(normalizeDefensiveAlignment({ evidenceFrameIndices: [1] }, ctx), null);
});

test('the AI may say HIGH but never CONFIRMED, and an odd confidence is the weakest', () => {
  assert.equal(normalizeDefensiveAlignment({ ...good, confidence: 'CONFIRMED' }, ctx)!.confidence, 'HIGH');
  assert.equal(normalizeDefensiveAlignment({ ...good, confidence: 'MEDIUM' }, ctx)!.confidence, 'MEDIUM');
  for (const odd of ['UNKNOWN', '', 'certain', undefined]) assert.equal(normalizeDefensiveAlignment({ ...good, confidence: odd }, ctx)!.confidence, 'LOW', String(odd));
});

test('with unreadable personnel the counts cannot be checked, so only shape is validated', () => {
  const r = normalizeDefensiveAlignment(good, { ...ctx, defensivePersonnel: 'UNKNOWN' })!;
  assert.equal(r.dl.length, 4);
  assert.equal(r.nickelSide, 'LEFT');
  assert.equal(parseDefensivePersonnelCounts('UNKNOWN'), null);
  assert.deepEqual(parseDefensivePersonnelCounts('4-2-5 NICKEL'), { dl: 4, lb: 2, db: 5 });
});

test('sides given in screen terms are turned into the offense left/right by the resolver, and dropped when it cannot', () => {
  const screen = {
    nickelSide: 'SCREEN_LEFT',
    dl: [{ side: 'SCREEN_LEFT', technique: '5' }, { side: 'SCREEN_LEFT', technique: '3' }, { side: 'SCREEN_RIGHT', technique: '3' }, { side: 'SCREEN_RIGHT', technique: '5' }],
    linebackers: [{ side: 'SCREEN_LEFT', depth: 'MID' }, { side: 'CENTER', depth: 'DEEP' }],
    evidenceFrameIndices: [1], confidence: 'HIGH'
  };
  // defense below the line: the offense faces down, so screen-left is the offense's RIGHT
  const faceDown = (v: string) => (v === 'SCREEN_LEFT' ? 'RIGHT' : v === 'SCREEN_RIGHT' ? 'LEFT' : v === 'CENTER' ? 'MIDDLE' : null);
  const a = normalizeDefensiveAlignment(screen, { ...ctx, resolveSide: faceDown })!;
  assert.equal(a.nickelSide, 'RIGHT');
  assert.deepEqual(a.dl.map((d) => d.side), ['RIGHT', 'RIGHT', 'LEFT', 'LEFT']);
  assert.deepEqual(a.linebackers.map((l) => l.side), ['RIGHT', 'MIDDLE']);
  // direction not established: nothing about sides can be trusted
  assert.equal(normalizeDefensiveAlignment(screen, { ...ctx, resolveSide: () => null }), null);
  // a screen word is not an offense side when no resolver is supplied
  assert.equal(normalizeDefensiveAlignment(screen, ctx), null);
});

test('an alignment stops applying when the evidence version or the labels it was read with change', () => {
  const a = normalizeDefensiveAlignment(good, ctx)!;
  assert.equal(isAlignmentCurrent(a, { evidenceVersion: 2, currentAnalysisRunId: 'RUN-1', front: 'EVEN', defensivePersonnel: '4-2-5 NICKEL' }), true);
  assert.equal(isAlignmentCurrent(a, { evidenceVersion: 3, currentAnalysisRunId: 'RUN-1', front: 'EVEN', defensivePersonnel: '4-2-5 NICKEL' }), false);
  assert.equal(isAlignmentCurrent(a, { evidenceVersion: 2, currentAnalysisRunId: 'RUN-1', front: 'OVER', defensivePersonnel: '4-2-5 NICKEL' }), false, 'the coach changed the front');
  assert.equal(isAlignmentCurrent(a, { evidenceVersion: 2, currentAnalysisRunId: 'RUN-1', front: 'EVEN', defensivePersonnel: '4-3 BASE' }), false);
  assert.equal(isAlignmentCurrent(undefined, { evidenceVersion: 2 }), false);
  assert.equal(isAlignmentCurrent({ ...a, source: 'COACH' as never }, { evidenceVersion: 2, currentAnalysisRunId: 'RUN-1', front: 'EVEN', defensivePersonnel: '4-2-5 NICKEL' }), false);
});

test('an alignment from an earlier run is not current, even when the labels and evidence version match', () => {
  const a = normalizeDefensiveAlignment(good, ctx)!;
  const snap = { evidenceVersion: 2, front: 'EVEN', defensivePersonnel: '4-2-5 NICKEL' };
  assert.equal(isAlignmentCurrent(a, { ...snap, currentAnalysisRunId: 'RUN-1' }), true);
  assert.equal(isAlignmentCurrent(a, { ...snap, currentAnalysisRunId: 'RUN-2' }), false, 'a later run that read no alignment must not keep drawing this one');
  assert.equal(isAlignmentCurrent(a, snap), false, 'no current run recorded');
});
