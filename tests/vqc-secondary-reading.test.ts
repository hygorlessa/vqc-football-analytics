import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDefensiveAlignment } from '../server/football/defensiveAlignment';
import { acrossToOffenseLane, acrossToOffenseSide } from '../server/football/playerCensus';
import { applyDefensiveAlignment, applyShellToSafeties, describeDefenseReading, parseShell, threeTechSideRead, type PlacedPlayer } from '../src/components/field/alignmentPlacement';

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

test('visible secondary players remain partial evidence and are never completed', () => {
  assert.deepEqual(normalizeDefensiveAlignment({ ...base, secondary: secondary.slice(0, 4) }, ctx)!.secondary!.map((s) => s.lane), [2, 1, 0, -1], 'four visible backs remain candidates for a 4-2-5');
  assert.deepEqual(normalizeDefensiveAlignment({ ...base, secondary: [...secondary.slice(0, 4), { role: 'CB', lane: 'MIDDLE', depth: 'DEEP' }] }, ctx)!.secondary, [], 'an unknown lane invalidates it');
  // two NICKEL entries is a labelling slip (seen on Clip 002): the five backs are kept, no one is named the nickel, and the side is unknown
  const twoNickels = secondary.map((s, i) => (i === 0 ? { ...s, role: 'NICKEL' } : s));
  const kept = normalizeDefensiveAlignment({ ...base, secondary: twoNickels, nickelSide: 'SCREEN_LEFT' }, ctx)!;
  assert.equal(kept.secondary!.length, 5);
  assert.equal(kept.secondary!.some((s) => s.role === 'NICKEL'), false, 'no back is named the nickel when two claimed it');
  assert.equal(kept.nickelSide, 'UNKNOWN', 'and the nickel side is then unknown, even if the model also gave one');
  assert.deepEqual(kept.secondary!.map((s) => s.lane), [2, 1, 0, -1, -2], 'every lane read is kept');
  assert.equal(normalizeDefensiveAlignment({ ...base, secondary: secondary.map((s) => ({ ...s, role: 'NICKEL' })) }, ctx)!.secondary!.length, 5, 'even five claims keep the five positions');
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
  assert.deepEqual(describeDefenseReading(noSecondary, true), { read: ['linha defensiva', 'linebackers', 'profundidade dos safeties (shell)'], template: ['lado do nickel, CBs e faixa dos safeties'] });
  assert.deepEqual(describeDefenseReading(normalizeDefensiveAlignment({ ...base, secondary }, ctx)!, true), { read: ['linha defensiva', 'linebackers', 'secundária'], template: [] });
  assert.deepEqual(describeDefenseReading(null, false), { read: [], template: ['linha defensiva', 'linebackers', 'nickel, CBs e safeties'] });
});

test('a linebacker is stepped beside the lineman he would cover on screen, never left behind him', () => {
  const out = applyDefensiveAlignment(template, normalizeDefensiveAlignment({ ...base, secondary }, ctx)!);
  const dl = out.filter((p) => p.unit === 'DL');
  const lb = out.filter((p) => p.unit === 'LB');
  assert.equal(lb.length, 2);
  for (const l of lb) for (const d of dl) assert.ok(Math.abs(l.x - d.x) >= 22 || Math.abs(l.y - d.y) >= 40, `${l.id} sits on ${d.id}`);
  assert.ok(Math.abs(lb[0].x - lb[1].x) >= 22, 'the two linebackers do not stack either');
});

test('the 3-tech side comes from the drawn reading, never from the formation strength', () => {
  assert.equal(threeTechSideRead(template), null, 'the template is not a reading');
  const read = applyDefensiveAlignment(template, normalizeDefensiveAlignment({ ...base, secondary }, ctx)!);
  const three = read.filter((p) => p.position === '3T');
  assert.equal(three.length, 1, 'the fixture has one 3-tech');
  assert.equal(threeTechSideRead(read), three[0].x > 360 ? 'RIGHT' : 'LEFT');
  assert.equal(threeTechSideRead([...read, { ...three[0], id: 'DT_X', x: 300 }]), null, 'two 3-techs: no single side');
});

test('the pre-snap shell sets how many safeties are deep when the secondary was not read', () => {
  assert.deepEqual(['1-HIGH', 'MOFC', '2-HIGH', 'MOFO', '0-HIGH', 'ROTATING', 'UNKNOWN', undefined].map(parseShell), ['ONE_HIGH', 'ONE_HIGH', 'TWO_HIGH', 'TWO_HIGH', 'ZERO_HIGH', null, null, null]);
  const deep = (list: PlacedPlayer[]) => list.filter((p) => p.id === 'FS' || p.id === 'SS').filter((p) => p.y <= 110).length;
  assert.equal(deep(template), 2, 'the neutral template draws two deep safeties');
  const one = applyShellToSafeties(template, 'ONE_HIGH');
  assert.equal(deep(one), 1, '1-high is one deep safety');
  const fs = one.find((p) => p.id === 'FS')!;
  assert.deepEqual([fs.x, fs.y], [360, 90], 'in the middle of the field');
  assert.equal(one.find((p) => p.id === 'SS')!.y, 150, 'the other safety is not deep');
  assert.equal(one.find((p) => p.id === 'SS')!.x, 430, 'his lane was not read, so the template lane stays');
  assert.equal(deep(applyShellToSafeties(template, 'TWO_HIGH')), 2);
  assert.equal(deep(applyShellToSafeties(template, 'ZERO_HIGH')), 0);
  assert.equal(applyShellToSafeties(template, null), template, 'no shell, no change');
  // corners and the nickel are never moved by the shell
  for (const id of ['CB1', 'CB2', 'NCK']) assert.deepEqual(one.find((p) => p.id === id), template.find((p) => p.id === id));
});
