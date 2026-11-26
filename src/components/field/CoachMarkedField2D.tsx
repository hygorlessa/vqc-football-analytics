import React, { useMemo } from 'react';
import type { CoachFieldLayout } from '../../../server/football/coachFieldLayout';
import { MARKED_FIELD as M, markedFieldModel } from './coachMarkedFieldModel';

/**
 * The 2D field drawn from the positions the coach marked on the video frame (normally T=0). It replaces the label-driven
 * template while a current marking exists. Markers carry no role and no identity; routes, coverage zones and gap matrices
 * of the template stay off because none of them is read from the video.
 */
export const CoachMarkedField2D: React.FC<{
  layout: CoachFieldLayout;
  title?: string;
  snapId?: string;
  className?: string;
  onShowModel?: () => void;
}> = ({ layout, title, snapId, className = '', onShowModel }) => {
  const model = useMemo(() => markedFieldModel(layout.calibration, layout.players), [layout]);

  return (
    <div className={`relative w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950/95 p-3 shadow-2xl ${className}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">{title || 'Campinho Tático 2D — posições marcadas'}</h3>
          {snapId && <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-xs font-semibold text-cyan-300">Snap {snapId}</span>}
          <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-xs font-semibold text-emerald-400">
            Marcado pelo treinador no quadro {layout.frameIndex}
          </span>
        </div>
        {onShowModel && (
          <button type="button" onClick={onShowModel}
            className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:text-white">
            Ver modelo da IA (esquema por rótulo)
          </button>
        )}
      </div>

      {!model.ok ? (
        <p role="alert" className="text-xs text-amber-300">{model.reason}</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${M.width} ${M.height}`} className="w-full rounded border border-slate-700 bg-emerald-950/60"
            role="img" aria-label="Campo com as posições marcadas pelo treinador no vídeo">
            <rect x={M.left} y={M.top} width={M.right - M.left} height={M.bottom - M.top} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="1.5" />
            {model.yardLines.map((l) => (
              <g key={l.d}>
                <line x1={M.left} x2={M.right} y1={l.y} y2={l.y} stroke="rgba(255,255,255,0.14)" strokeDasharray="4 4" />
                <text x={M.left + 8} y={l.y - 3} fontSize="9" fontFamily="monospace" fill="rgba(255,255,255,0.35)">{l.d > 0 ? `+${l.d}` : l.d}</text>
              </g>
            ))}
            <line x1={M.left} x2={M.right} y1={M.losY} y2={M.losY} stroke="#0ea5e9" strokeWidth="2.5" />
            <text x={M.right - 6} y={M.losY - 5} fontSize="9" fontFamily="monospace" fontWeight="bold" textAnchor="end" fill="#7dd3fc">LOS (bola)</text>
            <ellipse cx={model.ball.x} cy={model.ball.y} rx="7" ry="4.5" fill="#f59e0b" stroke="#fff" strokeWidth="1" />
            {model.spots.map((s) => (
              <g key={s.id} role="img" aria-label={`${s.side === 'OFFENSE' ? 'Ataque' : 'Defesa'} marcado ${s.id}`}>
                <circle cx={s.x} cy={s.y} r="12" fill={s.side === 'OFFENSE' ? '#0891b2' : '#be123c'} stroke="#fff" strokeWidth="1.5"
                  strokeDasharray={s.clipped ? '3 2' : undefined} />
                <text x={s.x} y={s.y + 3} fontSize="8" fontWeight="bold" textAnchor="middle" fill="#fff" fontFamily="monospace">{s.id}</text>
              </g>
            ))}
          </svg>
          <div className="mt-2 space-y-1 text-xs text-slate-300">
            <p>
              Ataque: {model.counts.offense.marked} marcados — {model.counts.offense.onLine} na linha
              ({model.counts.offense.leftOfBall} à esquerda da bola, {model.counts.offense.rightOfBall} à direita), {model.counts.offense.behindLine} atrás dela.
            </p>
            <p>
              Defesa: {model.counts.defense.marked} marcados — {model.counts.defense.front} até 2,5 jardas da bola,
              {' '}{model.counts.defense.second} entre 2,5 e 7, {model.counts.defense.deep} além de 7 jardas.
            </p>
            {model.counts.clipped > 0 && <p className="text-amber-300">{model.counts.clipped} marcador(es) fora das laterais calibradas (contorno tracejado).</p>}
            <p className="text-slate-400">
              Posições que você marcou no quadro, convertidas pela calibração de 4 pontos (visão do atacante, ataque para cima, 10 unidades por jarda de profundidade).
              Os marcadores não dizem posição nem identidade do jogador; as faixas acima só descrevem onde cada um está. Rotas, zonas de cobertura e matrizes do
              modelo ficam desligadas porque não são lidas do vídeo.
            </p>
          </div>
        </>
      )}
    </div>
  );
};
