import test from 'node:test';
import assert from 'node:assert/strict';
import { CoachFieldLayoutInputSchema, isLayoutCurrent, type CoachFieldLayout } from '../server/football/coachFieldLayout';

const calibration = {
  imagePoints: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.12 }, { x: 0.88, y: 0.85 }, { x: 0.12, y: 0.8 }],
  lineSpacingYards: 20, fieldWidthYards: 53.33, attackToward: 'B', ball: { x: 0.5, y: 0.45 }
};
const base = () => ({
  expectedRevision: 0, expectedEvidenceVersion: 1, expectedSnapMomentSeconds: 3, frameIndex: 4, calibration,
  players: [{ id: 'O1', side: 'OFFENSE', image: { x: 0.4, y: 0.5 } }, { id: 'D1', side: 'DEFENSE', image: { x: 0.5, y: 0.4 } }]
});

test('a valid coach layout parses', () => {
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base()).success, true);
});

test('unknown keys, duplicate ids, side/id mismatch and >11 per side are rejected', () => {
  assert.equal(CoachFieldLayoutInputSchema.safeParse({ ...base(), formation: 'TRIPS' }).success, false);
  const dup = base(); dup.players.push({ id: 'O1', side: 'OFFENSE', image: { x: 0.3, y: 0.3 } });
  assert.equal(CoachFieldLayoutInputSchema.safeParse(dup).success, false);
  const mismatch = base(); mismatch.players[0] = { id: 'D5', side: 'OFFENSE', image: { x: 0.3, y: 0.3 } };
  assert.equal(CoachFieldLayoutInputSchema.safeParse(mismatch).success, false);
  const many = base();
  many.players = Array.from({ length: 12 }, (_, i) => ({ id: `O${i + 1}`, side: 'OFFENSE', image: { x: 0.2, y: 0.3 } }));
  assert.equal(CoachFieldLayoutInputSchema.safeParse(many).success, false);
  assert.equal(CoachFieldLayoutInputSchema.safeParse({ ...base(), players: [] }).success, false);
});

test('coordinates outside the image and degenerate calibrations are rejected', () => {
  const outside = base(); outside.players[0].image = { x: 1.2, y: 0.5 };
  assert.equal(CoachFieldLayoutInputSchema.safeParse(outside).success, false);
  const bowtie = base();
  bowtie.calibration = { ...calibration, imagePoints: [calibration.imagePoints[0], calibration.imagePoints[2], calibration.imagePoints[1], calibration.imagePoints[3]] };
  assert.equal(CoachFieldLayoutInputSchema.safeParse(bowtie).success, false);
});

test('a stored layout is current only for the same evidence version and T=0', () => {
  const layout = {
    version: 1, source: 'COACH_MANUAL', frameIndex: 4, evidenceVersion: 2, snapMomentSeconds: 3,
    calibration, players: base().players, editedBy: 'u', editedAt: 'now'
  } as unknown as CoachFieldLayout;
  assert.equal(isLayoutCurrent(layout, { evidenceVersion: 2, snapMomentSeconds: 3.005 }), true);
  assert.equal(isLayoutCurrent(layout, { evidenceVersion: 3, snapMomentSeconds: 3 }), false);
  assert.equal(isLayoutCurrent(layout, { evidenceVersion: 2, snapMomentSeconds: 4 }), false);
  assert.equal(isLayoutCurrent(null, { evidenceVersion: 2, snapMomentSeconds: 3 }), false);
});
