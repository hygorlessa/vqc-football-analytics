import { buildFieldMapper, type FieldCalibrationInput } from '../../../shared/fieldCalibration';
import type { CoachFieldLayoutInput } from '../../../server/football/coachFieldLayout';

/**
 * What the 2D field draws when the coach marked the players on the video frame. Pure geometry on the coach's own clicks:
 * no template, no role, no identity and no formation name. Same canvas as the label-driven field (720 x 380, sidelines at
 * x 30 and 690, the ball on the scrimmage line at y 210, 10 units per yard of depth).
 */
export const MARKED_FIELD = { width: 720, height: 380, left: 30, right: 690, top: 20, bottom: 360, losY: 210, unitsPerYardDepth: 10 } as const;

type Player = CoachFieldLayoutInput['players'][number];

export interface MarkedSpot { id: string; side: 'OFFENSE' | 'DEFENSE'; u: number; d: number; x: number; y: number; clipped: boolean }

export interface MarkedCounts {
  offense: { marked: number; onLine: number; leftOfBall: number; rightOfBall: number; behindLine: number };
  defense: { marked: number; front: number; second: number; deep: number };
  clipped: number;
}

export type MarkedFieldModel =
  | { ok: true; spots: MarkedSpot[]; ball: { x: number; y: number }; fieldWidthYards: number; counts: MarkedCounts; yardLines: { d: number; y: number }[] }
  | { ok: false; reason: string };

/** Depth bands in yards from the ball. They describe where a marker is, never what position the player plays. */
export const DEPTH_BANDS = { onLine: 1.5, front: 2.5, second: 7, ballLateral: 0.5 } as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function markedFieldModel(calibration: FieldCalibrationInput, players: Player[]): MarkedFieldModel {
  const mapper = buildFieldMapper(calibration);
  if (!mapper.ok) return { ok: false, reason: mapper.reason };
  const W = mapper.fieldWidthYards;
  const M = MARKED_FIELD;
  const toX = (u: number) => M.left + (u / W) * (M.right - M.left);
  const toY = (d: number) => M.losY - d * M.unitsPerYardDepth;
  const ballU = mapper.toDiagram(calibration.ball).u;

  const spots: MarkedSpot[] = [];
  for (const p of players) {
    const { u, d } = mapper.toDiagram(p.image);
    if (!Number.isFinite(u) || !Number.isFinite(d)) continue;
    const x = toX(u);
    const y = toY(d);
    const clipped = x < M.left - 6 || x > M.right + 6 || y < M.top || y > M.bottom;
    spots.push({ id: p.id, side: p.side, u, d, x: clamp(x, 12, M.width - 12), y: clamp(y, 12, M.height - 8), clipped });
  }

  const off = spots.filter((s) => s.side === 'OFFENSE');
  const def = spots.filter((s) => s.side === 'DEFENSE');
  const line = off.filter((s) => Math.abs(s.d) <= DEPTH_BANDS.onLine);
  const counts: MarkedCounts = {
    offense: {
      marked: off.length,
      onLine: line.length,
      leftOfBall: line.filter((s) => s.u < ballU - DEPTH_BANDS.ballLateral).length,
      rightOfBall: line.filter((s) => s.u > ballU + DEPTH_BANDS.ballLateral).length,
      behindLine: off.filter((s) => s.d < -DEPTH_BANDS.onLine).length
    },
    defense: {
      marked: def.length,
      front: def.filter((s) => s.d <= DEPTH_BANDS.front).length,
      second: def.filter((s) => s.d > DEPTH_BANDS.front && s.d <= DEPTH_BANDS.second).length,
      deep: def.filter((s) => s.d > DEPTH_BANDS.second).length
    },
    clipped: spots.filter((s) => s.clipped).length
  };

  const yardLines: { d: number; y: number }[] = [];
  for (let d = -15; d <= 15; d += 5) if (d !== 0) yardLines.push({ d, y: toY(d) });
  return { ok: true, spots, ball: { x: toX(ballU), y: M.losY }, fieldWidthYards: W, counts, yardLines };
}
