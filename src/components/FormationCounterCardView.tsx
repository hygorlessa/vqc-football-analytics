import React from 'react';
import { FormationCounterCard } from '../../server/types/football';
import { fill } from '../../shared/i18n';
import { useLocale } from '../i18n/LocaleContext';

interface FormationCounterCardViewProps {
  card: FormationCounterCard;
  onEditCheck?: (card: FormationCounterCard) => void;
  onViewSnaps?: (snapIds: string[]) => void;
  onPlayClip?: (snapId: string) => void;
}

export const FormationCounterCardView: React.FC<FormationCounterCardViewProps> = ({
  card,
  onEditCheck,
  onViewSnaps,
  onPlayClip
}) => {
  const { t: tr } = useLocale();
  const { runPct, passPct } = card.runPassRatio;
  const isLightBox = card.boxAdvantageStatus === 'LIGHT_BOX';
  const isLoadedBox = card.boxAdvantageStatus === 'LOADED_BOX';

  const boxBadgeColor = isLightBox
    ? 'bg-amber-900/60 text-amber-200 border-amber-600'
    : isLoadedBox
    ? 'bg-blue-900/60 text-blue-200 border-blue-600'
    : 'bg-emerald-900/60 text-emerald-200 border-emerald-600';

  return (
    <div className="bg-slate-900 border border-slate-700/80 rounded-xl p-5 shadow-lg flex flex-col justify-between hover:border-slate-500 transition-all">
      {/* Header: Formation geometry & sample size */}
      <div>
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 text-xs font-bold rounded bg-indigo-600 text-white">
                {card.personnel}
              </span>
              <h3 className="text-lg font-bold text-white tracking-wide">
                {card.formationFamily} {card.strength !== 'UNKNOWN' ? card.strength : ''}
              </h3>
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              Backfield: <span className="text-slate-200 font-medium">{card.backfield}</span>
            </div>
          </div>

          <div className="text-right">
            <span className="text-sm font-extrabold text-indigo-400">
              {card.frequencyPct}%
            </span>
            <div className="text-[11px] text-slate-400">
              {card.snapCount} {card.snapCount === 1 ? 'snap' : 'snaps'}
            </div>
          </div>
        </div>

        {card.sampleSizeAlert && (
          <div className="mb-3 px-2 py-1 rounded bg-amber-950/70 border border-amber-700/50 text-[11px] text-amber-300 flex items-center gap-1.5">
            <span className="font-bold">⚠️ {tr('Amostra Reduzida (N < 3):')}</span> {fill(tr('Métricas calculadas por agregação hierárquica ({label}).'), { label: `${card.personnel} ${card.formationFamily}` })}
          </div>
        )}

        {/* Tendency Split Bar */}
        <div className="mb-4">
          <div className="flex justify-between text-xs font-semibold mb-1">
            <span className="text-emerald-400">{fill(tr('Corrida: {pct}% (Lift: {lift}x)'), { pct: runPct, lift: card.runLift })}</span>
            <span className="text-sky-400">{fill(tr('Passe: {pct}%'), { pct: passPct })}</span>
          </div>
          <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden flex">
            <div
              className="bg-emerald-500 h-full transition-all"
              style={{ width: `${runPct}%` }}
              title={fill(tr('Corrida: {pct}%'), { pct: runPct })}
            />
            <div
              className="bg-sky-500 h-full transition-all"
              style={{ width: `${passPct}%` }}
              title={fill(tr('Passe: {pct}%'), { pct: passPct })}
            />
          </div>
        </div>

        {/* Primary Concepts & Key Threats */}
        <div className="grid grid-cols-2 gap-2 text-xs mb-4">
          <div className="bg-slate-800/80 rounded-lg p-2.5 border border-slate-700/50">
            <span className="text-slate-400 block text-[10px] uppercase font-semibold">{tr('Top Corrida')}</span>
            <span className="text-slate-100 font-bold block truncate">{card.topRunConcept.name}</span>
            <span className="text-slate-400 text-[11px]">
              {fill(tr('{pct}% das corridas ({yards} yds)'), { pct: card.topRunConcept.pct, yards: card.topRunConcept.avgYards })}
            </span>
            {card.primaryCarrier && (
              <span className="mt-1 inline-block text-[10px] text-emerald-400 font-semibold bg-emerald-950/60 px-1.5 py-0.5 rounded">
                {fill(tr('Alvo: {name}'), { name: card.primaryCarrier })}
              </span>
            )}
          </div>

          <div className="bg-slate-800/80 rounded-lg p-2.5 border border-slate-700/50">
            <span className="text-slate-400 block text-[10px] uppercase font-semibold">{tr('Top Passe')}</span>
            <span className="text-slate-100 font-bold block truncate">{card.topPassConcept.name}</span>
            <span className="text-slate-400 text-[11px]">
              {fill(tr('{pct}% dos passes ({yards} yds)'), { pct: card.topPassConcept.pct, yards: card.topPassConcept.avgYards })}
            </span>
            {card.primaryTarget && (
              <span className="mt-1 inline-block text-[10px] text-sky-400 font-semibold bg-sky-950/60 px-1.5 py-0.5 rounded">
                {fill(tr('Alvo: {name}'), { name: card.primaryTarget })}
              </span>
            )}
          </div>
        </div>

        {/* Installed Team Answer */}
        <div className="bg-slate-950/70 border border-slate-700 rounded-lg p-3 mb-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
              {tr('Resposta Instalada da Defesa')}
            </span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${boxBadgeColor}`}>
              {card.boxAdvantageStatus}
            </span>
          </div>

          <div className="text-sm font-bold text-white mb-1">
            {card.teamCallName}
          </div>

          <div className="flex flex-wrap gap-2 text-xs text-slate-300 mb-2">
            <span className="bg-slate-800 px-2 py-0.5 rounded">Front: <strong>{card.checkedFront}</strong></span>
            <span className="bg-slate-800 px-2 py-0.5 rounded">{tr('Cobertura:')} <strong>{card.checkedCoverage}</strong></span>
          </div>

          <p className="text-xs text-slate-400 italic">
            "{card.coachingCheckNote}"
          </p>
        </div>

        {/* Tactical Vulnerabilities & High-Threat Alerts */}
        {card.identifiedVulnerabilities.length > 0 && (
          <div className="space-y-1.5 mb-3">
            {card.identifiedVulnerabilities.map((vuln, idx) => (
              <div
                key={idx}
                className="px-2.5 py-1.5 rounded-md bg-rose-950/60 border border-rose-700/50 text-[11px] text-rose-200"
              >
                ⚠️ {vuln}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between pt-3 border-t border-slate-800 gap-2">
        <button
          type="button"
          onClick={() => onViewSnaps?.(card.supportingSnapIds)}
          className="text-xs text-slate-400 hover:text-white underline decoration-slate-600 transition"
        >
          {fill(tr('{count} snaps catalogados'), { count: card.supportingSnapIds.length })}
        </button>

        <div className="flex items-center gap-1.5">
          {card.supportingSnapIds[0] && onPlayClip && (
            <button
              type="button"
              onClick={() => onPlayClip(card.supportingSnapIds[0])}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs transition"
              title={tr('Ver vídeo do snap principal')}
            >
              {tr('▶ Vídeo')}
            </button>
          )}

          {onEditCheck && (
            <button
              type="button"
              onClick={() => onEditCheck(card)}
              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-xs font-semibold shadow transition"
            >
              {tr('Ajustar Cheque')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

