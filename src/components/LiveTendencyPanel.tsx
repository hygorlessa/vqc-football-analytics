import React, { useMemo, useState } from 'react';
import { liveFormationTendency, type DistanceBucket, type LiveTendencyRow } from '../../server/analytics/liveFormationTendency';
import { fill } from '../../shared/i18n';
import { useLocale } from '../i18n/LocaleContext';

const chip = (on: boolean) =>
  `min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold ${
    on ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
  }`;

const DISTANCES: Array<[DistanceBucket, string]> = [['SHORT', 'Curta (1–3)'], ['MEDIUM', 'Média (4–6)'], ['LONG', 'Longa (7+)']];

/** The operator tags the formation by hand; the panel answers from audited snaps already on the device. */
export const LiveTendencyPanel: React.FC<{ rows: LiveTendencyRow[] }> = ({ rows }) => {
  const { t: tr } = useLocale();
  const [family, setFamily] = useState<string | null>(null);
  const [down, setDown] = useState<number | undefined>();
  const [distance, setDistance] = useState<DistanceBucket | undefined>();

  // Most-seen formations first, so the likely tap is the nearest one.
  const families = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) if (r.formationFamily !== 'UNKNOWN') counts.set(r.formationFamily, (counts.get(r.formationFamily) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [rows]);

  if (families.length === 0) return null;
  const result = family && families.includes(family) ? liveFormationTendency(rows, { formationFamily: family, down, distance }) : null;
  const widened = result && ((distance && result.scope !== 'SITUATION') || (down && result.scope === 'FORMATION'));

  return (
    <section aria-label={tr('Tendência ao vivo')} className="space-y-3 rounded-2xl border border-white/10 bg-slate-900 p-5">
      <div>
        <h3 className="text-base font-semibold text-white">{tr('Tendência ao vivo')}</h3>
        <p className="text-xs text-slate-400">{tr('Marque a formação que você vê. Os números são contagens dos snaps auditados deste adversário, não uma previsão.')}</p>
      </div>

      <div role="group" aria-label={tr('Formação')} className="flex flex-wrap gap-2">
        {families.map((f) => (
          <button key={f} type="button" aria-pressed={family === f} onClick={() => setFamily(f)} className={chip(family === f)}>{f}</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <div role="group" aria-label={tr('Descida')} className="flex flex-wrap gap-2">
          {[1, 2, 3, 4].map((d) => (
            <button key={d} type="button" aria-pressed={down === d} onClick={() => setDown(down === d ? undefined : d)} className={chip(down === d)}>{fill(tr('{d}ª'), { d })}</button>
          ))}
        </div>
        <div role="group" aria-label={tr('Distância')} className="flex flex-wrap gap-2">
          {DISTANCES.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={distance === key} disabled={!down} onClick={() => setDistance(distance === key ? undefined : key)} className={`${chip(distance === key)} disabled:opacity-40`}>{tr(label)}</button>
          ))}
        </div>
      </div>

      <div aria-live="polite" className="rounded-xl border border-white/10 bg-slate-950/50 p-4">
        {!result ? (
          <p className="text-sm text-slate-400">{tr('Escolha uma formação.')}</p>
        ) : result.sample === 0 ? (
          <p className="text-sm text-slate-300">{tr('Nenhum snap auditado nesta formação.')}</p>
        ) : (
          <>
            <p className="text-2xl font-bold text-white">
              {fill(tr('Passe {pass}% · Corrida {run}%'), { pass: result.passPct!, run: result.runPct! })}
            </p>
            <p className="mt-1 text-sm text-slate-300">
              {fill(tr('{pass} passes e {run} corridas em {n} snaps auditados.'), { pass: result.pass, run: result.run, n: result.sample })}
            </p>
            {widened && (
              <p className="mt-1 text-xs text-amber-300">
                {result.scope === 'DOWN'
                  ? tr('Poucos snaps nessa distância: mostrando a descida inteira.')
                  : tr('Poucos snaps nessa situação: mostrando a formação em todas as descidas.')}
              </p>
            )}
            {result.smallSample && <p className="mt-1 text-xs text-amber-300">{tr('Amostra pequena: trate como indício, não como tendência.')}</p>}
          </>
        )}
      </div>
    </section>
  );
};
