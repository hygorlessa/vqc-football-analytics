import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDefensiveAlignment, type PlacedPlayer } from '../src/components/field/alignmentPlacement';
import type { DefensiveAlignment } from '../server/football/defensiveAlignment';

const p = (id: string, unit: string, x: number, y = 194): PlacedPlayer => ({ id, side: 'DEFENSE', unit, x, y, position: id, label: id, alignment: 'template' });
const template = [
  p('DE_W', 'DL', 490), p('NT_1', 'DL', 342), p('DT_3', 'DL', 306), p('DE_S', 'DL', 250),
  p('WILL', 'LB', 320, 164), p('MIKE', 'LB', 380, 164), p('NCK', 'DB', 535, 180),
  { ...p('X', 'SKILL', 105, 226), side: 'OFFENSE' }
];
const align = (patch: Partial<DefensiveAlignment> = {}): DefensiveAlignment => ({
  source: 'AI_HYPOTHESIS', evidenceVersion: 1, analysisRunId: 'R', front: 'EVEN', defensivePersonnel: '4-2-5 NICKEL',
  nickelSide: 'LEFT',
  dl: [{ side: 'LEFT', technique: '5' }, { side: 'LEFT', technique: '3' }, { side: 'RIGHT', technique: '3' }, { side: 'RIGHT', technique: '5' }],
  linebackers: [{ side: 'LEFT', depth: 'MID' }, { side: 'RIGHT', depth: 'SHALLOW' }],
  evidenceFrameIndices: [1], confidence: 'HIGH', ...patch
});
const get = (list: PlacedPlayer[], id: string) => list.find((q) => q.id === id)!;

test('no alignment, no change', () => {
  assert.equal(applyDefensiveAlignment(template, null), template);
  assert.equal(applyDefensiveAlignment(template, undefined), template);
});

test('the nickel goes to the side the Tagger read, the offense is untouched', () => {
  const out = applyDefensiveAlignment(template, align());
  assert.equal(get(out, 'NCK').x, 185);
  assert.equal(get(applyDefensiveAlignment(template, align({ nickelSide: 'RIGHT' })), 'NCK').x, 535);
  assert.equal(get(applyDefensiveAlignment(template, align({ nickelSide: 'UNKNOWN' })), 'NCK').x, 535, 'unknown keeps the template');
  assert.deepEqual(get(out, 'X'), get(template, 'X'));
});

test('DL markers follow the read techniques, keeping the template ids', () => {
  const out = applyDefensiveAlignment(template, align());
  const xs = ['DE_S', 'DT_3', 'NT_1', 'DE_W'].map((id) => get(out, id).x); // template order by x: 250,306,342,490
  assert.deepEqual(xs, [272, 315, 405, 448]);
  assert.equal(get(out, 'DE_S').label, '5T');
  assert.match(get(out, 'DE_S').alignment, /leitura da IA/);
});

test('linebackers follow side and depth', () => {
  const out = applyDefensiveAlignment(template, align());
  // side LEFT/RIGHT is x 318/402, but each stands right behind a 3-tech (315/405), so he is stepped into the gap, 26 away
  assert.deepEqual([get(out, 'WILL').x, get(out, 'WILL').y], [341, 160]);
  assert.deepEqual([get(out, 'MIKE').x, get(out, 'MIKE').y], [379, 172]);
});

test('two linebackers on one side are spread, not stacked on the same point', () => {
  const out = applyDefensiveAlignment(template, align({ linebackers: [{ side: 'RIGHT', depth: 'MID' }, { side: 'RIGHT', depth: 'MID' }] }));
  assert.notEqual(get(out, 'WILL').x, get(out, 'MIKE').x);
});

test('a group whose count differs from the template keeps the template', () => {
  const out = applyDefensiveAlignment(template, align({ dl: align().dl.slice(0, 3), linebackers: [{ side: 'MIDDLE', depth: 'MID' }] }));
  for (const id of ['DE_W', 'NT_1', 'DT_3', 'DE_S', 'WILL', 'MIKE']) assert.deepEqual(get(out, id), get(template, id), id);
  assert.equal(get(out, 'NCK').x, 185, 'the nickel is still applied');
});

test('does not mutate its input', () => {
  const copy = JSON.parse(JSON.stringify(template));
  applyDefensiveAlignment(template, align());
  assert.deepEqual(template, copy);
});
