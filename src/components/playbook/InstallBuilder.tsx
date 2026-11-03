import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Printer, Save, Trash2 } from 'lucide-react';
import type { PlayDiagram, PlayInstall } from '../../../server/playbooks/playDiagram';
import { addPlayToInstall, duplicateInstall, moveInstallItem } from './playbookState';
import { TacticalFieldSvg } from './TacticalFieldSvg';
import type { PlayEditorAction } from './playDiagramState';
import { api } from '../../api/client';
import { fill } from '../../../shared/i18n';
import { useLocale } from '../../i18n/LocaleContext';

const noEdit: React.Dispatch<PlayEditorAction> = () => undefined;

interface Props {
  teamId: string;
  teamColor?: string;
  diagrams: PlayDiagram[];
  installs: PlayInstall[];
  onSave: (install: PlayInstall) => Promise<PlayInstall>;
  /** Roles that may read but not edit the playbook: nothing that creates, changes or removes an install is shown. */
  readOnly?: boolean;
}

export const InstallBuilder: React.FC<Props> = ({ teamId, teamColor, diagrams, installs, onSave, readOnly = false }) => {
  const { t: tr } = useLocale();
  const [current, setCurrent] = useState<PlayInstall | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [sectionName, setSectionName] = useState('');
  const [activeSectionId, setActiveSectionId] = useState('');
  const [pinnedDiagrams, setPinnedDiagrams] = useState<Record<string, PlayDiagram>>({});
  const readyPlays = useMemo(() => diagrams.filter((diagram) => diagram.status === 'READY'), [diagrams]);
  const id = () => crypto.randomUUID();

  const openInstall = async (install: PlayInstall) => {
    setCurrent(install);
    setMessage('');
    try {
      const entries = await Promise.all(install.items.map(async (item) => {
        const diagram = await api.getPlayDiagramRevision(teamId, item.diagramId, item.diagramRevision);
        return [item.diagramId, diagram] as const;
      }));
      setPinnedDiagrams(Object.fromEntries(entries));
    } catch {
      setMessage(tr('Não foi possível carregar a revisão exata de uma jogada; os itens do install foram preservados.'));
    }
  };

  const create = () => setCurrent({
    installId: '', teamId, name: '', description: '',
    sections: [{ sectionId: id(), name: 'Openers' }], items: [], status: 'DRAFT', revision: 0
  });

  const save = async () => {
    if (!current?.name.trim()) { setMessage(tr('Dê um nome ao install antes de salvar.')); return; }
    setSaving(true);
    setMessage('');
    try {
      const saved = await onSave({ ...current, status: current.items.length ? 'READY' : 'DRAFT' });
      setCurrent(saved);
      setMessage(tr('Install salvo.'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : tr('Falha ao salvar. Seus itens continuam na tela.'));
    } finally {
      setSaving(false);
    }
  };

  const add = (diagram: PlayDiagram) => {
    if (!current) return;
    const sectionId = activeSectionId || current.sections[0]?.sectionId || '';
    const next = addPlayToInstall(current, diagram, sectionId, id);
    if (!next) { setMessage(tr('A jogada não está pronta ou já aparece neste install.')); return; }
    setCurrent(next);
    setMessage('');
  };

  const reorder = (itemId: string, direction: -1 | 1, sectionId: string) => {
    if (!current) return;
    const sectionItems = current.items.filter((item) => item.sectionId === sectionId).sort((a, b) => a.position - b.position);
    const index = sectionItems.findIndex((item) => item.itemId === itemId);
    const next = moveInstallItem(current, itemId, index + direction, sectionId);
    if (next) setCurrent(next);
  };

  return (
    <div className="h-full min-h-0 overflow-y-auto bg-[#060d1f] p-4 text-slate-100 md:p-6">
      <style>{'@media print { .install-no-print { display: none !important; } .install-print-card { break-inside: avoid; } }'}</style>
      <div className="mx-auto max-w-[1400px]">
        <header className="install-no-print mb-5 flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-xl font-black text-white">{tr('Installs')}</h1><p className="text-xs text-slate-400">{tr('Monte, organize e apresente sequências de jogadas')}</p></div>
          <div className="flex gap-2">
            {!readOnly && <button onClick={create} className="min-h-11 rounded-lg border border-indigo-700 px-4 text-sm text-indigo-200">{tr('Novo install')}</button>}
            {current && !readOnly && <button onClick={() => {
              const copy = duplicateInstall(current, id);
              setCurrent(copy);
              setActiveSectionId('');
            }} className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs"><Copy className="h-4 w-4" /> {tr('Duplicar')}</button>}
            {current && <button onClick={() => window.print()} className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs"><Printer className="h-4 w-4" /> {tr('Apresentar / imprimir')}</button>}
            {current && !readOnly && <button disabled={saving} onClick={() => void save()} className="flex min-h-11 items-center gap-2 rounded-lg bg-cyan-700 px-4 text-xs font-bold disabled:opacity-50"><Save className="h-4 w-4" /> {saving ? tr('Salvando…') : tr('Salvar install')}</button>}
          </div>
        </header>
        {readOnly && <p role="note" className="install-no-print mb-3 rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm text-slate-300">{tr('Somente leitura: apenas treinador principal e coordenador editam o playbook.')}</p>}
        {message && <p role="status" className="install-no-print mb-3 rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm text-amber-200">{message}</p>}
        {!current ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {installs.map((install) => <button key={install.installId} onClick={() => void openInstall(install)}
              className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-left hover:border-indigo-700">
              <strong className="block text-white">{install.name}</strong><span className="mt-1 block text-xs text-slate-400">{fill(tr('{count} jogada(s) · revisão {revision}'), { count: install.items.length, revision: install.revision })}</span>
            </button>)}
            {!installs.length && <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center md:col-span-2 xl:col-span-3"><p className="text-slate-300">{tr('Nenhum install salvo nesta equipe.')}</p>{!readOnly && <button onClick={create} className="mt-4 min-h-10 rounded border border-indigo-700 px-4 text-sm text-indigo-200">{tr('Criar install')}</button>}</div>}
          </div>
        ) : (
          <div>
            <div className="mb-5 grid gap-3 md:grid-cols-2">
              <label className="text-xs text-slate-400">{tr('Nome do install')}<input value={current.name} readOnly={readOnly} onChange={(event) => setCurrent({ ...current, name: event.target.value })}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white" /></label>
              <label className="text-xs text-slate-400">{tr('Descrição')}<input value={current.description} readOnly={readOnly} onChange={(event) => setCurrent({ ...current, description: event.target.value })}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white" /></label>
            </div>
            <div className={`grid gap-5 ${readOnly ? '' : 'xl:grid-cols-[minmax(280px,0.7fr)_minmax(0,1.3fr)]'}`}>
              {!readOnly && <aside className="install-no-print rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <h2 className="mb-3 font-bold text-white">{tr('Biblioteca · jogadas prontas')}</h2>
                <div className="max-h-[60vh] space-y-2 overflow-y-auto">
                  {readyPlays.map((diagram) => (
                    <div key={diagram.diagramId} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 p-3">
                      <div className="min-w-0"><strong className="block truncate text-sm text-white">{diagram.name}</strong><span className="text-[10px] text-slate-400">{diagram.unit.replace('_', ' ')} · {fill(tr('rev. {revision}'), { revision: diagram.revision })}</span></div>
                      <button onClick={() => add(diagram)} aria-label={fill(tr('Adicionar {name}'), { name: diagram.name })} className="min-h-10 shrink-0 rounded border border-indigo-700 px-3 text-xs text-indigo-200">{tr('Adicionar')}</button>
                    </div>
                  ))}
                  {!readyPlays.length && <p className="text-sm text-slate-400">{tr('Jogadas aparecem aqui quando houver 11 posições nomeadas em cada lado.')}</p>}
                </div>
              </aside>}
              <section>
                {!readOnly && <div className="install-no-print mb-3 flex gap-2">
                  <input value={sectionName} onChange={(event) => setSectionName(event.target.value)} placeholder={tr('Nova seção')}
                    className="min-h-10 flex-1 rounded border border-slate-700 bg-slate-900 px-3 text-xs text-white" />
                  <button onClick={() => {
                    if (!sectionName.trim()) return;
                    const sectionId = id();
                    setCurrent({ ...current, sections: [...current.sections, { sectionId, name: sectionName.trim() }] });
                    setActiveSectionId(sectionId);
                    setSectionName('');
                  }} className="min-h-10 rounded border border-slate-700 px-3 text-xs">{tr('Adicionar seção')}</button>
                </div>}
                {!readOnly && <label className="install-no-print mb-4 flex items-center gap-2 text-xs text-slate-400">
                  {tr('Adicionar novas jogadas em')}
                  <select value={activeSectionId || current.sections[0]?.sectionId || ''} onChange={(event) => setActiveSectionId(event.target.value)}
                    className="min-h-10 rounded border border-slate-700 bg-slate-900 px-2 text-xs text-white">
                    {current.sections.map((item) => <option key={item.sectionId} value={item.sectionId}>{item.name}</option>)}
                  </select>
                </label>}
                {current.sections.map((section) => {
                  const sectionItems = current.items.filter((item) => item.sectionId === section.sectionId).sort((a, b) => a.position - b.position);
                  return <div key={section.sectionId} className="mb-4">
                    <h2 className="mb-2 border-b border-indigo-900 pb-2 text-sm font-bold uppercase tracking-wider text-indigo-200">{section.name}</h2>
                    {!sectionItems.length && <p className="mb-3 text-xs text-slate-500">{tr('Adicione jogadas prontas a esta seção.')}</p>}
                    {sectionItems.map((item, index) => {
                      const latest = diagrams.find((candidate) => candidate.diagramId === item.diagramId);
                      const pinned = pinnedDiagrams[item.diagramId];
                      const diagram = pinned?.revision === item.diagramRevision ? pinned
                        : latest?.revision === item.diagramRevision ? latest : undefined;
                      return <article key={item.itemId} className="install-print-card mb-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                        <div className="mb-3 flex items-center gap-3">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-950 text-sm font-bold text-indigo-200">{index + 1}</span>
                          <div className="min-w-0 flex-1"><h3 className="truncate font-bold text-white">{diagram?.name || latest?.name || tr('Jogada arquivada')}</h3><p className="text-[10px] text-slate-400">{fill(tr('Rev. {revision}'), { revision: item.diagramRevision })}{diagram?.status === 'ARCHIVED' ? tr(' · arquivada') : ''}</p></div>
                          {!readOnly && <div className="install-no-print flex gap-1">
                            <button disabled={!index} onClick={() => reorder(item.itemId, -1, section.sectionId)} aria-label={tr('Mover para cima')} className="h-9 w-9 rounded border border-slate-700 disabled:opacity-30"><ArrowUp className="mx-auto h-4 w-4" /></button>
                            <button disabled={index === sectionItems.length - 1} onClick={() => reorder(item.itemId, 1, section.sectionId)} aria-label={tr('Mover para baixo')} className="h-9 w-9 rounded border border-slate-700 disabled:opacity-30"><ArrowDown className="mx-auto h-4 w-4" /></button>
                            <button onClick={() => setCurrent({ ...current, items: current.items.filter((candidate) => candidate.itemId !== item.itemId) })} aria-label={tr('Remover jogada do install')} className="h-9 w-9 rounded border border-rose-900 text-rose-300"><Trash2 className="mx-auto h-4 w-4" /></button>
                          </div>}
                        </div>
                        {diagram && <div className="grid grid-cols-2 gap-2 text-[10px]">
                          <span className="rounded bg-cyan-950/60 p-2 text-cyan-200">{fill(tr('Nossa equipe: {formation}'), { formation: diagram.own.formationName || '—' })}</span>
                          <span className="rounded bg-rose-950/60 p-2 text-rose-200">{fill(tr('Adversário: {formation}'), { formation: diagram.opponent.formationName || '—' })}</span>
                          {diagram.notes && <p className="col-span-2 text-xs text-slate-300">{diagram.notes}</p>}
                          <div className="col-span-2 mt-2"><TacticalFieldSvg diagram={diagram} teamColor={teamColor} dispatch={noEdit} editable={false} /></div>
                        </div>}
                        {!diagram && <p className="text-xs text-amber-200">{fill(tr('Revisão {revision} salva; os detalhes ainda não estão disponíveis.'), { revision: item.diagramRevision })}</p>}
                      </article>;
                    })}
                  </div>;
                })}
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
