import React, { useMemo } from 'react';
import { buildFieldMapper, type FieldCalibrationInput } from '../../../shared/fieldCalibration';
import type { CoachFieldLayoutInput } from '../../../server/football/coachFieldLayout';

type Player = CoachFieldLayoutInput['players'][number];

/**
 * Field diagram that shows ONLY what the coach marked on the video frame, converted to yards by
 * the coach's own 4-point calibration. There is no template and no inferred player: with no marks
 * it renders nothing but an explanation.
 */
export const CoachFieldLayoutBoard: React.FC<{
  calibration: FieldCalibrationInput | null;
  players: Player[];
}> = ({ calibration, players }) => {
  const model = useMemo(() => {
    if (!calibration) return null;
    const mapper = buildFieldMapper(calibration);
    if (!mapper.ok) return { error: mapper.reason as string };
    const placed = players.map(p => ({ ...p, ...mapper.toDiagram(p.image) })).filter(p => Number.isFinite(p.u) && Number.isFinite(p.d));
    return { mapper, placed, ballU: mapper.toDiagram(calibration.ball).u };
  }, [calibration, players]);

  if (!model) {
    return <p className="text-xs text-slate-500">Calibre o campo (4 pontos) e marque a bola para ver o diagrama.</p>;
  }
  if ('error' in model) return <p role="alert" className="text-xs text-amber-300">{model.error}</p>;

  const { mapper, placed, ballU } = model;
  const W = mapper.fieldWidthYards;
  const S = 10; // px per yard
  const margin = 4;
  const ds = placed.map(p => p.d);
  const dMax = Math.max(12, Math.ceil((Math.max(0, ...ds) + 3) / 5) * 5);
  const dMin = Math.min(-12, Math.floor((Math.min(0, ...ds) - 3) / 5) * 5);
  const x = (u: number) => (u + margin) * S;
  const y = (d: number) => (dMax - d) * S;
  const width = (W + margin * 2) * S;
  const height = (dMax - dMin) * S;
  const outside = placed.filter(p => p.u < -1 || p.u > W + 1).length;
  const gridDs: number[] = [];
  for (let d = Math.ceil(dMin / 5) * 5; d <= dMax; d += 5) gridDs.push(d);

  return (
    <div className="space-y-1">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full rounded border border-slate-700 bg-emerald-950/60"
        role="img" aria-label="Diagrama do campo com as posições marcadas pelo treinador">
        {gridDs.map(d => (
          <g key={d}>
            <line x1={x(0)} x2={x(W)} y1={y(d)} y2={y(d)} stroke="#94a3b8" strokeOpacity={d === 0 ? 0 : 0.25} strokeDasharray="4 4" />
            {d !== 0 && <text x={x(-0.6)} y={y(d) + 3} fontSize="8" textAnchor="end" fill="#94a3b8">{d > 0 ? `+${d}` : d}</text>}
          </g>
        ))}
        {[mapper.lineDs.a, mapper.lineDs.b].map((d, i) => d >= dMin && d <= dMax && (
          <line key={i} x1={x(0)} x2={x(W)} y1={y(d)} y2={y(d)} stroke="#fbbf24" strokeOpacity={0.5} />
        ))}
        <line x1={x(0)} x2={x(0)} y1={0} y2={height} stroke="#e2e8f0" strokeWidth={2} />
        <line x1={x(W)} x2={x(W)} y1={0} y2={height} stroke="#e2e8f0" strokeWidth={2} />
        <line x1={x(0)} x2={x(W)} y1={y(0)} y2={y(0)} stroke="#22d3ee" strokeWidth={2} />
        <text x={x(W) + 4} y={y(0) + 3} fontSize="8" fill="#22d3ee">LOS (bola)</text>
        {placed.map(p => (
          <g key={p.id}>
            <circle cx={x(p.u)} cy={y(p.d)} r={7} fill={p.side === 'OFFENSE' ? '#0891b2' : '#be123c'}
              stroke="#fff" strokeWidth={1.5} strokeDasharray={p.u < -1 || p.u > W + 1 ? '3 2' : undefined} />
            <text x={x(p.u)} y={y(p.d) + 2.5} fontSize="6.5" textAnchor="middle" fill="#fff" fontWeight="bold">{p.id}</text>
          </g>
        ))}
        <ellipse cx={x(ballU)} cy={y(0)} rx={4} ry={2.6} fill="#f59e0b" stroke="#fff" strokeWidth={1} />
      </svg>
      <p className="text-[10px] text-slate-400">
        Posições marcadas pelo treinador no frame e convertidas por geometria (campo calibrado por 4 pontos). Visão do atacante, ataque para cima.
        Linhas tracejadas a cada 5 jardas a partir da bola; linhas âmbar = linhas usadas na calibração.
        {outside > 0 && ` ${outside} marcador(es) fora das laterais calibradas (contorno tracejado).`}
      </p>
    </div>
  );
};
