import React, { useEffect, useState } from 'react';
import type { PlayDiagram } from '../../../server/playbooks/playDiagram';
import { fill } from '../../../shared/i18n';
import { useLocale } from '../../i18n/LocaleContext';
import { convertLegacyDesign, fingerprintLegacySource, parseLegacyDesigns, type LegacyPlayDesign } from './legacyPlayImport';

interface Props {
  teamId: string;
  onImport: (diagram: PlayDiagram) => Promise<void>;
  onClose: () => void;
}

const IMPORT_KEY = 'vqc_playbook_legacy_imported';

export const LegacyPlayImport: React.FC<Props> = ({ teamId, onImport, onClose }) => {
  const { t: tr } = useLocale();
  const [designs, setDesigns] = useState<LegacyPlayDesign[]>([]);
  const [sourceHash, setSourceHash] = useState('');
  const [imported, setImported] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem('vqc_custom_play_designs');
      if (!raw) { setError(tr('Não há jogadas locais antigas neste navegador.')); return; }
      const parsed = parseLegacyDesigns(raw);
      if (parsed.error) { setError(tr(parsed.error)); return; }
      const hash = fingerprintLegacySource(raw);
      setDesigns(parsed.designs);
      setSourceHash(hash);
      const saved = JSON.parse(localStorage.getItem(IMPORT_KEY) || '[]');
      setImported(new Set(Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : []));
    } catch {
      setError(tr('O armazenamento local está indisponível ou contém dados inválidos.'));
    }
  }, []);

  const importOne = async (source: LegacyPlayDesign) => {
    const key = `${sourceHash}:${source.id}`;
    setBusyId(source.id);
    setError('');
    try {
      await onImport(convertLegacyDesign(source, teamId));
      const next = new Set(imported).add(key);
      localStorage.setItem(IMPORT_KEY, JSON.stringify([...next]));
      setImported(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('A importação falhou. A origem local foi preservada.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-labelledby="legacy-import-title">
      <section className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl border border-slate-700 bg-[#0b1323] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div><h2 id="legacy-import-title" className="text-lg font-black text-white">{tr('Importar jogadas locais antigas')}</h2>
            <p className="mt-1 text-xs text-slate-400">{tr('A origem não será alterada. Cada importação cria um rascunho separado para revisão.')}</p></div>
          <button onClick={onClose} aria-label={tr('Fechar importação')} className="h-10 w-10 rounded border border-slate-700 text-slate-300">×</button>
        </div>
        {error && <p role="alert" className="mt-3 rounded border border-rose-800 bg-rose-950/50 p-3 text-sm text-rose-200">{error}</p>}
        <div className="mt-4 space-y-2">
          {designs.map((source) => {
            const done = imported.has(`${sourceHash}:${source.id}`);
            const busy = busyId === source.id;
            return <article key={source.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3">
              <div><strong className="text-sm text-white">{source.name}</strong><p className="mt-1 text-[11px] text-slate-400">{fill(tr('{formation} · posições e rotas legadas requerem revisão'), { formation: source.formation || tr('Formação desconhecida') })}</p></div>
              <button disabled={done || Boolean(busyId)} onClick={() => void importOne(source)}
                className="min-h-10 rounded border border-indigo-700 px-3 text-xs text-indigo-200 disabled:opacity-40">
                {done ? tr('Já importada') : busy ? tr('Importando…') : tr('Importar como rascunho')}
              </button>
            </article>;
          })}
          {sourceHash && !designs.length && <p className="text-sm text-slate-400">{tr('O arquivo local não contém registros compatíveis.')}</p>}
        </div>
        <div className="mt-4 flex justify-end"><button onClick={onClose} className="min-h-10 rounded-lg bg-slate-800 px-4 text-sm text-white">{tr('Concluído')}</button></div>
      </section>
    </div>
  );
};
