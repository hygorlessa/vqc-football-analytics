import React from 'react';
import { ArchiveRestore, Copy, Edit3, Plus, Search, Trash2 } from 'lucide-react';
import type { PlayDiagram, PlayUnit } from '../../../server/playbooks/playDiagram';
import { fill } from '../../../shared/i18n';
import { useLocale } from '../../i18n/LocaleContext';
import { filterPlayDiagrams } from './playbookState';

interface Props {
  diagrams: PlayDiagram[];
  unit: PlayUnit;
  query: string;
  onQueryChange: (value: string) => void;
  onCreate: () => void;
  onEdit: (diagram: PlayDiagram) => void;
  onArchive: (diagram: PlayDiagram) => void;
  onDuplicate: (diagram: PlayDiagram) => void;
  onImportLegacy?: () => void;
  onAddToInstall?: (diagram: PlayDiagram) => void;
  /** Roles that may read but not edit the playbook: nothing that creates, opens for editing, copies or archives a play is shown. */
  readOnly?: boolean;
}

export const PlayLibrary: React.FC<Props> = ({
  diagrams, unit, query, onQueryChange, onCreate, onEdit, onArchive, onDuplicate, onAddToInstall, onImportLegacy, readOnly = false
}) => {
  const { t: tr } = useLocale();
  const [showArchived, setShowArchived] = React.useState(false);
  const visible = filterPlayDiagrams(diagrams, query, unit, showArchived);
  return (
    <div className="flex h-full min-h-0 flex-col bg-[#060d1f] text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
        <div><h1 className="text-xl font-black text-white">Playbook Studio</h1><p className="text-xs text-slate-400">{tr('Jogadas e installs da equipe')}</p></div>
        <div className="flex gap-2">
          <button onClick={() => setShowArchived((value) => !value)} aria-pressed={showArchived}
            className="min-h-11 rounded-lg border border-slate-700 px-3 text-xs text-slate-300">{showArchived ? tr('Ocultar arquivadas') : tr('Ver arquivadas')}</button>
          {onImportLegacy && !readOnly && <button onClick={onImportLegacy} className="min-h-11 rounded-lg border border-slate-700 px-3 text-xs text-slate-300">{tr('Importar antigas')}</button>}
          {!readOnly && <button onClick={onCreate} className="flex min-h-11 items-center gap-2 rounded-lg bg-cyan-700 px-4 text-sm font-bold text-white"><Plus className="h-4 w-4" /> {tr('Nova jogada')}</button>}
        </div>
      </div>
      {readOnly && <p role="note" className="border-b border-slate-800 bg-slate-900/60 px-5 py-2 text-xs text-slate-300">{tr('Somente leitura: apenas treinador principal e coordenador editam o playbook.')}</p>}
      <div className="border-b border-slate-800 px-5 py-3">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder={tr('Buscar nome, formação, tags e notas…')}
            className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-900 pl-10 pr-3 text-sm text-white outline-none focus:border-cyan-600" />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-5">
        {!visible.length ? (
          <div className="mx-auto mt-12 max-w-md rounded-2xl border border-dashed border-slate-700 p-8 text-center">
            <h2 className="font-bold text-white">{tr('Ainda não há jogadas nesta lista')}</h2>
            {!readOnly && <p className="mt-2 text-sm text-slate-400">{tr('Crie um rascunho, escolha uma formação revisada para cada lado e complete os 11 jogadores.')}</p>}
            {!readOnly && <button onClick={onCreate} className="mt-5 min-h-11 rounded-lg border border-cyan-700 px-4 text-sm text-cyan-200">{tr('Criar primeira jogada')}</button>}
          </div>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2 2xl:grid-cols-3">
            {visible.map((diagram) => (
              <article key={diagram.diagramId} className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
                <div className="flex h-24 items-center justify-center gap-5 bg-[#101a2d] px-4">
                  <span className="flex items-center gap-1 text-[10px] font-bold text-cyan-200">● {diagram.own.formationName || tr('Sem formação')}</span>
                  <span className="text-[10px] text-slate-600">VS</span>
                  <span className="flex items-center gap-1 text-[10px] font-bold text-rose-200">● {diagram.opponent.formationName || tr('Sem formação')}</span>
                  <span className="ml-auto text-[10px] text-slate-500">{diagram.own.players.length}/11 · {diagram.opponent.players.length}/11</span>
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div><h2 className="font-bold text-white">{diagram.name}</h2><p className="mt-1 text-[11px] text-slate-400">{fill(tr('{unit} · revisão {revision}'), { unit: diagram.unit.replace('_', ' '), revision: diagram.revision })}</p></div>
                    <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${diagram.status === 'READY' ? 'bg-emerald-950 text-emerald-300' : diagram.status === 'ARCHIVED' ? 'bg-slate-800 text-slate-300' : 'bg-amber-950 text-amber-300'}`}>{diagram.status === 'READY' ? tr('PRONTA') : diagram.status === 'ARCHIVED' ? tr('ARQUIVADA') : tr('RASCUNHO')}</span>
                  </div>
                  {diagram.tags.length > 0 && <p className="mt-2 text-[11px] text-cyan-300">{diagram.tags.join(' · ')}</p>}
                  {diagram.notes && <p className="mt-2 line-clamp-2 text-xs text-slate-400">{diagram.notes}</p>}
                  {!readOnly && <div className="mt-4 flex flex-wrap gap-2">
                    <button onClick={() => onEdit(diagram)} className="flex min-h-10 items-center gap-1.5 rounded border border-slate-700 px-3 text-xs text-slate-100"><Edit3 className="h-3.5 w-3.5" /> {tr('Abrir')}</button>
                    <button onClick={() => onDuplicate(diagram)} className="flex min-h-10 items-center gap-1.5 rounded border border-slate-700 px-3 text-xs text-slate-300"><Copy className="h-3.5 w-3.5" /> {tr('Duplicar')}</button>
                    {onAddToInstall && diagram.status === 'READY' && <button onClick={() => onAddToInstall(diagram)} className="min-h-10 rounded border border-indigo-800 px-3 text-xs text-indigo-200">{tr('Adicionar ao install')}</button>}
                    <button onClick={() => onArchive(diagram)} aria-label={fill(diagram.status === 'ARCHIVED' ? tr('Restaurar {name}') : tr('Arquivar {name}'), { name: diagram.name })} className="ml-auto flex min-h-10 items-center gap-1 rounded border border-slate-800 px-3 text-xs text-slate-400">{diagram.status === 'ARCHIVED' ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />} {diagram.status === 'ARCHIVED' ? tr('Restaurar') : tr('Arquivar')}</button>
                  </div>}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
