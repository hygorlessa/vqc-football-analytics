import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MARKED_FIELD, markedFieldModel } from '../src/components/field/coachMarkedFieldModel';
import { TacticalField2D } from '../src/components/field/TacticalField2D';
import { buildFieldMapper, type FieldCalibrationInput } from '../shared/fieldCalibration';
import type { CoachFieldLayout } from '../server/football/coachFieldLayout';

// Synthetic frame (no real video): an upright rectangle of two yard lines 10 yd apart, sideline to sideline.
const calibration: FieldCalibrationInput = {
  imagePoints: [{ x: 0.2, y: 0.8 }, { x: 0.8, y: 0.8 }, { x: 0.8, y: 0.2 }, { x: 0.2, y: 0.2 }],
  lineSpacingYards: 10, fieldWidthYards: 53.33, attackToward: 'A', ball: { x: 0.5, y: 0.5 }
};
const mapper = buildFieldMapper(calibration);
if (!mapper.ok) throw new Error('fixture calibration must be valid');
const ballU = mapper.toDiagram(calibration.ball).u;

const at = (id: string, side: 'OFFENSE' | 'DEFENSE', x: number, y: number) => ({ id, side, image: { x, y } });
// 11 on offense (5 on the ball's row, 6 behind or wide) and 11 on defense (4 close, 3 mid, 4 deep), image-plane positions only.
const players = [
  ...[0.44, 0.47, 0.5, 0.53, 0.56].map((x, i) => at(`O${i + 1}`, 'OFFENSE', x, 0.5)),
  at('O6', 'OFFENSE', 0.5, 0.5 + 0.12), at('O7', 'OFFENSE', 0.55, 0.5 + 0.12), at('O8', 'OFFENSE', 0.3, 0.5), at('O9', 'OFFENSE', 0.7, 0.5),
  at('O10', 'OFFENSE', 0.36, 0.5), at('O11', 'OFFENSE', 0.64, 0.5 + 0.05),
  ...[0.44, 0.48, 0.52, 0.56].map((x, i) => at(`D${i + 1}`, 'DEFENSE', x, 0.5 - 0.03)),
  at('D5', 'DEFENSE', 0.4, 0.5 - 0.14), at('D6', 'DEFENSE', 0.5, 0.5 - 0.14), at('D7', 'DEFENSE', 0.6, 0.5 - 0.14),
  ...[0.25, 0.4, 0.6, 0.75].map((x, i) => at(`D${i + 8}`, 'DEFENSE', x, 0.5 - 0.3))
] as CoachFieldLayout['players'];
const layout: CoachFieldLayout = {
  version: 1, source: 'COACH_MANUAL', frameIndex: 9, evidenceVersion: 2, snapMomentSeconds: 5.8,
  calibration, players, editedBy: 'coach', editedAt: '2026-11-24T00:00:00.000Z'
};

test('the ball sits on the scrimmage line and a marker on the ball is at depth zero', () => {
  const m = markedFieldModel(calibration, [at('O1', 'OFFENSE', 0.5, 0.5)] as CoachFieldLayout['players']);
  assert.ok(m.ok);
  if (!m.ok) return;
  assert.equal(m.ball.y, MARKED_FIELD.losY);
  assert.ok(Math.abs(m.spots[0].y - MARKED_FIELD.losY) < 0.01);
  assert.ok(Math.abs(m.spots[0].x - m.ball.x) < 0.01);
});

test('the sidelines of the calibration land on the sidelines the field draws, and depth has two sides', () => {
  const m = markedFieldModel(calibration, [at('O1', 'OFFENSE', 0.2, 0.5), at('O2', 'OFFENSE', 0.8, 0.5), at('D1', 'DEFENSE', 0.5, 0.3), at('O3', 'OFFENSE', 0.5, 0.7)] as CoachFieldLayout['players']);
  assert.ok(m.ok);
  if (!m.ok) return;
  const [a, b, deep, behind] = m.spots;
  // Which image side is the attacker's left depends on the click order and direction; the two edges are the two sidelines.
  const [leftX, rightX] = [a.x, b.x].sort((p, q) => p - q);
  assert.ok(Math.abs(leftX - MARKED_FIELD.left) < 0.5 && Math.abs(rightX - MARKED_FIELD.right) < 0.5);
  assert.ok((deep.y - MARKED_FIELD.losY) * (behind.y - MARKED_FIELD.losY) < 0, 'one is downfield and the other behind the ball');
});

test('counts describe where the markers are: no roles, no formation name, denominators kept', () => {
  const m = markedFieldModel(calibration, players);
  assert.ok(m.ok);
  if (!m.ok) return;
  assert.equal(m.spots.length, 22);
  assert.equal(m.counts.offense.marked, 11);
  assert.equal(m.counts.defense.marked, 11);
  assert.equal(m.counts.offense.onLine + m.counts.offense.behindLine <= 11, true);
  assert.equal(m.counts.defense.front + m.counts.defense.second + m.counts.defense.deep, 11);
  assert.ok(!('formation' in m.counts) && !('roles' in m.counts));
  assert.ok(m.counts.offense.leftOfBall >= 1 && m.counts.offense.rightOfBall >= 1);
  void ballU;
});

test('a marker far outside the calibrated field is clamped and flagged, never silently moved', () => {
  const m = markedFieldModel(calibration, [at('O1', 'OFFENSE', 0.02, 0.5)] as CoachFieldLayout['players']);
  assert.ok(m.ok);
  if (!m.ok) return;
  assert.equal(m.spots[0].clipped, true);
  assert.equal(m.counts.clipped, 1);
});

test('an invalid calibration fails closed with the reason, no drawing', () => {
  const bad = markedFieldModel({ ...calibration, imagePoints: [{ x: 0.2, y: 0.2 }, { x: 0.5, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.9, y: 0.2 }] }, players);
  assert.equal(bad.ok, false);
});

test('rendered: a current marking replaces the template; the template stays one click away', () => {
  const html = (props: Record<string, unknown>) => renderToString(React.createElement(TacticalField2D as React.ComponentType<Record<string, unknown>>, {
    snapId: 'SNAP-X', formation: 'TRIPS LEFT', baseFront: 'EVEN', baseCoverage: 'COVER 1', ...props
  }));
  const withMarks = html({ coachLayout: layout });
  assert.equal((withMarks.match(/Ataque marcado/g) ?? []).length, 11);
  assert.equal((withMarks.match(/Defesa marcado/g) ?? []).length, 11);
  assert.match(withMarks, /Marcado pelo treinador no quadro (<!-- -->)?9/);
  assert.match(withMarks, /Ver modelo da IA/);
  assert.equal((withMarks.match(/aria-label="Ataque:/g) ?? []).length, 0, 'no template player is drawn');
  assert.ok(!/EM CONFLITO/.test(withMarks) && !/Zonas de Cobertura/.test(withMarks), 'template overlays are off');
  const noMarks = html({});
  assert.equal((noMarks.match(/Ataque marcado/g) ?? []).length, 0);
  assert.equal((noMarks.match(/aria-label="Ataque:/g) ?? []).length, 11, 'without a marking the template is unchanged');
  const example = html({ coachLayout: layout, illustrative: true, snapId: undefined });
  assert.equal((example.match(/Ataque marcado/g) ?? []).length, 0, 'the no-data example never shows a marking');
});

test('the Film Room passes only a marking that is current for the snap', () => {
  const room = fs.readFileSync('src/pages/FilmRoom.tsx', 'utf8');
  assert.match(room, /coachLayout=\{isLayoutCurrent\(selectedSnap\.coachFieldLayout, selectedSnap\) \? selectedSnap\.coachFieldLayout : null\}/);
});
