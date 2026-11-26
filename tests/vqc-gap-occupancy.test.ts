import test from 'node:test';
import assert from 'node:assert/strict';
import { readGapOccupancy, type GapMarker } from '../src/components/field/gapOccupancy';

const D = (id: string, unit: string, x: number, y: number): GapMarker => ({ id, side: 'DEFENSE', unit, x, y, label: id });
const byId = (r: ReturnType<typeof readGapOccupancy>, id: string) => r.find((g) => g.id === id)!;

test('a lineman in a gap occupies it, a stacked linebacker marks it, an empty gap is free', () => {
  const r = readGapOccupancy([D('DT', 'DL', 414, 194), D('MIKE', 'LB', 342, 160), D('OFFENSE-LIKE', 'DB', 306, 100)]);
  assert.deepEqual([byId(r, 'B_R').occupant, byId(r, 'B_R').by], ['DL', 'DT']);
  assert.deepEqual([byId(r, 'A_L').occupant, byId(r, 'A_L').by], ['LB', 'MIKE']);
  assert.equal(byId(r, 'B_L').occupant, 'NONE', 'a deep back is not in a gap');
  assert.equal(r.length, 8);
});

test('a lineman wins over a linebacker behind him, and only defense counts', () => {
  const r = readGapOccupancy([D('NT', 'DL', 342, 194), D('MIKE', 'LB', 342, 160), { id: 'X', side: 'OFFENSE', unit: 'OL', x: 378, y: 226, label: 'X' }]);
  assert.deepEqual([byId(r, 'A_L').occupant, byId(r, 'A_L').by], ['DL', 'NT']);
  assert.equal(byId(r, 'A_R').occupant, 'NONE');
});

test('the 3-tech read on the offense left (x below center) occupies the left B gap, not the right one', () => {
  const r = readGapOccupancy([D('3T', 'DL', 306, 194)]);
  assert.equal(byId(r, 'B_L').occupant, 'DL');
  assert.equal(byId(r, 'B_R').occupant, 'NONE');
});
