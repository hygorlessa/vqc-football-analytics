import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDefensiveAlignment } from '../server/football/defensiveAlignment';
import { acrossToOffenseLane, acrossToOffenseSide } from '../server/football/playerCensus';
import { applyDefensiveAlignment, describeDefenseReading, type PlacedPlayer } from '../src/components/field/alignmentPlacement';

const facing = 'DOWN' as const; // the defense is below the line on screen
const ctx = {
  evidenceVersion: 2, analysisRunId: 'RUN-X', front: 'EVEN', defensivePersonnel: '4-2-5 NICKEL', frameCount: 12,
  resolveSide: (v: string) => acrossToOffenseSide(v, facing),
  resolveLane: (v: string) => acrossToOffenseLane(v, facing)
};
const base = {
  nickelSide: 'UNKNOWN',
  dl: [{ side: 'SCREEN_LEFT', technique: '5' }, { side: 'SCREEN_LEFT', technique: '3' }, { side: 'SCREEN_RIGHT', technique: '1' }, { side: 'SCREEN_RIGHT', technique: '5' }],
  linebackers: [{ side: 'SCREEN_LEFT', depth: 'MID' }, { side: 'SCREEN_RIGHT', depth: 'MID' }],
  evidenceFrameIndices: [2, 3],
  confidence: 'MEDIUM'
};
const secondary = [
  { role: 'CB', lane: 'FAR_SCREEN_LEFT', depth: 'SHALLOW' },
  { role: 'NICKEL', lane: 'SCREEN_LEFT', depth: 'SHALLOW' },
  { role: 'S', lane: 'CENTER', depth: 'DEEP' },
  { role: 'S', lane: 'SCREEN_RIGHT', depth: 'MID' },
  { role: 'CB', lane: 'FAR_SCREEN_RIGHT', depth: 'SHALLOW' }
];

test('lanes follow the offense direction and keep the FAR_ distance', () => {
  assert.deepEqual(['FAR_SCREEN_LEFT', 'SCREEN_LEFT', 'CENTER', 'SCREEN_RIGHT', 'FAR_SCREEN_RIGHT'].map((a) => acrossToOffenseLane(a, 'UP')), [-2, -1, 0, 1, 2]);
  assert.deepEqual(['FAR_SCREEN_LEFT', 'SCREEN_LEFT', 'CENTER', 'SCREEN_RIGHT', 'FAR_SCREEN_RIGHT'].map((a) => acrossToOffenseLane(a, 'DOWN')), [2, 1, 0, -1, -2]);
  assert.equal(acrossToOffenseLane('FAR_SCREEN_TOP', 'RIGHT'), -2);
  assert.equal(acrossToOffenseLane('SCREEN_LEFT', 'UNKNOWN'), null, 'no direction, no lane');
  assert.equal(acrossToOffenseLane('SCREEN_TOP', 'UP'), null, 'a vertical position does not fit a horizontal line');
});

test('a complete secondary read keeps every back, with the nickel taken from its own lane', () => {
  const a = normalizeDefensiveAlignment({ ...base, secondary }, ctx)!;
  assert.equal(a.secondary!.length, 5);
  assert.deepEqual(a.secondary!.map((s) => s.lane), [2, 1, 0, -1, -2], 'defense below: screen-left is the offense right');
  assert.equal(a.nickelSide, 'RIGHT', 'the nickel stood on screen-left, which is the offense right');
});

test('a secondary that does not account for every back is dropped whole, never completed', () => {
  assert.deepEqual(normalizeDefensiveAlignment({ ...base, secondary: secondary.slice(0, 4) }, ctx)!.secondary, [], 'four backs cannot be a 4-2-5');
  assert.deepEqual(normalizeDefensiveAlignment({ ...base, secondary: [...secondary.slice(0, 4), { role: 'CB', lane: 'MIDDLE', depth: 'DEEP' }] }, ctx)!.secondary, [], 'an unknown lane invalidates it');
  const twoNickels = secondary.map((s, i) => (i === 0 ? { ...s, role: 'NICKEL' } : s));
  assert.deepEqual(normalizeDefensiveAlignment({ ...base, secondary: twoNickels }, ctx)!.secondary, []);
  assert.equal(normalizeDefensiveAlignment({ ...base, secondary: undefined }, ctx)!.secondary!.length, 0, 'absent stays empty');
});

const P = (id: string, unit: string, x: number, y: number): PlacedPlayer => ({ id, side: 'DEFENSE', unit, x, y, position: id, label: id, alignment: 'template' });
const template = [P('DE_L', 'DL', 270, 194), P('DT_L', 'DL', 318, 194), P('DT_R', 'DL', 402, 194), P('DE_R', 'DL', 450, 194), P('MIKE', 'LB', 342, 164), P('WILL', 'LB', 378, 164),
  P('CB1', 'DB', 105, 165), P('CB2', 'DB', 625, 165), P('FS', 'DB', 290, 105), P('SS', 'DB', 430, 105), P('NCK', 'DB', 535, 180)];

test('the secondary is drawn where it was read: one deep middle safety, backs at their lanes and depths', () => {
  const out = applyDefensiveAlignment(template, normalizeDefensiveAlignment({ ...base, secondary }, ctx)!);
  const db = out.filter((p) => p.unit === 'DB').sort((a, b) => a.x - b.x);
  assert.deepEqual(db.map((p) => [p.label, p.x, p.y]), [['CB', 100, 175], ['S', 230, 135], ['S', 360, 95], ['NCK', 490, 175], ['CB', 620, 175]]);
  // the template's two-safety neutral look is gone: exactly one back is deep
  assert.equal(db.filter((p) => p.y <= 100).length, 1);
});

test('without a secondary read the template stays and the caption says what is not read', () => {
  const noSecondary = normalizeDefensiveAlignment({ ...base, secondary: [] }, ctx)!;
  const out = applyDefensiveAlignment(template, noSecondary);
  assert.deepEqual(out.filter((p) => p.unit === 'DB'), template.filter((p) => p.unit === 'DB'));
  assert.deepEqual(describeDefenseReading(noSecondary, true), { read: ['linha defensiva', 'linebackers'], template: ['nickel, CBs e safeties (o shell lido não move os marcadores)'] });
  assert.deepEqual(describeDefenseReading(normalizeDefensiveAlignment({ ...base, secondary }, ctx)!, true), { read: ['linha defensiva', 'linebackers', 'secundária'], template: [] });
  assert.deepEqual(describeDefenseReading(null, false), { read: [], template: ['linha defensiva', 'linebackers', 'nickel, CBs e safeties'] });
});
