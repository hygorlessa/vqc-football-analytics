import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { PixelFootballMascot } from './PixelFootballMascot';
import { pickTip, readDismissed, writeDismissed, type TipPage } from './coachTips';
import { useLocale } from '../../i18n/LocaleContext';

const browserStorage = () => {
  try { return window.localStorage; } catch { return null; }
};

/** A small, dismissible hint from Coach Pigskin. Each tip can be hidden for good; nothing is sent anywhere. */
/** `skipIds` hides tips for now without dismissing them for good (e.g. a tip the page already says on screen). */
export const CoachTip: React.FC<{ page: TipPage; className?: string; skipIds?: readonly string[] }> = ({ page, className = '', skipIds = [] }) => {
  const { t: tr } = useLocale();
  const [dismissed, setDismissed] = useState(() => readDismissed(browserStorage()));
  const [cursor, setCursor] = useState(0);
  const skipKey = skipIds.join('|');
  const tip = useMemo(() => pickTip(page, new Set([...dismissed, ...skipIds]), cursor), [page, dismissed, cursor, skipKey]);
  if (!tip) return null;

  const dismiss = () => {
    const next = new Set(dismissed).add(tip.id);
    writeDismissed(browserStorage(), next);
    setDismissed(next);
  };

  return (
    <div
      role="note"
      data-testid="coach-tip"
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-cyan-900/60 bg-slate-900/80 px-3 py-2 text-xs text-slate-200 ${className}`}
    >
      <PixelFootballMascot size="sm" mood="talking" />
      <p className="min-w-0 flex-1 basis-48 leading-relaxed">
        <span className="font-black uppercase tracking-wider text-cyan-300">{tr('Dica do Coach Pigskin')}: </span>
        {tr(tip.text)}
      </p>
      <button type="button" onClick={() => setCursor((c) => c + 1)} className="min-h-11 shrink-0 rounded-lg px-2 text-xs text-cyan-300 underline hover:bg-white/5 hover:text-cyan-100 sm:min-h-9">
        {tr('Outra dica')}
      </button>
      <button type="button" onClick={dismiss} aria-label={tr('Entendi, não mostrar esta dica')} title={tr('Entendi, não mostrar esta dica')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white sm:h-9 sm:w-9">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
