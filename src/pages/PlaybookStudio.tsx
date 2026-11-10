import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { api } from '../api/client';
import { useTeamContext } from '../teams/TeamContext';
import { canEditPlaybook } from '../components/playbook/playbookPermissions';
import { fill } from '../../shared/i18n';
import { useLocale } from '../i18n/LocaleContext';
import { PageSkeleton } from '../components/ui';
import { PlayDiagramEditor } from '../components/playbook/PlayDiagramEditor';
import { PlayLibrary } from '../components/playbook/PlayLibrary';
import { InstallBuilder } from '../components/playbook/InstallBuilder';
import { LegacyPlayImport } from '../components/playbook/LegacyPlayImportDialog';
import { playDiagramReducer, createEmptyPlay, type PlayEditorState } from '../components/playbook/playDiagramState';
import { getZoneAnchoredFieldPosition } from '../components/playbook/playFieldMarkings';
import type { FormationTemplate, PlayDiagram, PlayInstall, PlayUnit, PlaySide } from '../../server/playbooks/playDiagram';
import type { FormationTemplateInput, PlayDiagramInput, PlayInstallInput } from '../../server/playbooks/playbookSchemas';

type StudioSection = 'PLAYS' | 'INSTALLS';
const units: Array<{ value: PlayUnit; label: string }> = [
  { value: 'OFFENSE', label: 'Ataque' },
  { value: 'DEFENSE', label: 'Defesa' },
  { value: 'SPECIAL_TEAMS', label: 'Special teams' }
];

export const PlaybookStudio: React.FC = () => {
  const { t: tr } = useLocale();
  const { teams, activeTeam, activeMembership, selectTeam } = useTeamContext();
  const readOnly = !canEditPlaybook(activeMembership);
  const teamId = activeTeam?.teamId ?? '';
  const [unit, setUnit] = useState<PlayUnit>('OFFENSE');
  const [section, setSection] = useState<StudioSection>('PLAYS');
  const [diagrams, setDiagrams] = useState<PlayDiagram[]>([]);
  const [templates, setTemplates] = useState<FormationTemplate[]>([]);
  const [installs, setInstalls] = useState<PlayInstall[]>([]);
  const [editor, setEditor] = useState<PlayEditorState | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revisionConflict, setRevisionConflict] = useState(false);
  const [showLegacyImport, setShowLegacyImport] = useState(false);

  const load = useCallback(async () => {
    if (!teamId.trim()) return;
    setLoading(true);
    setError('');
    try {
      const [nextDiagrams, nextTemplates, nextInstalls] = await Promise.all([
        api.getPlayDiagrams(teamId.trim()),
        api.getFormationTemplates(teamId.trim()),
        api.getPlayInstalls(teamId.trim())
      ]);
      setDiagrams(nextDiagrams);
      setTemplates(nextTemplates);
      setInstalls(nextInstalls);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Não foi possível carregar os dados desta equipe.'));
    } finally {
      setLoading(false);
    }
  }, [teamId, tr]);

  useEffect(() => { void load(); }, [load]);

  const edit = (diagram: PlayDiagram) => {
    const copy = structuredClone(diagram);
    copy.fieldPosition ??= getZoneAnchoredFieldPosition(copy.fieldZone ?? 'UNKNOWN');
    setEditor({ diagram: copy, past: [], future: [] });
  };
  const create = () => setEditor(createEmptyPlay(teamId.trim(), unit));

  const saveDiagram = async (
    status: 'DRAFT' | 'READY' = 'READY',
    target: PlayDiagram | undefined = editor?.diagram
  ) => {
    if (!target) return;
    if (!target.name.trim()) { setError(tr('Dê um nome à jogada para salvar o rascunho.')); return; }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { diagramId, revision, createdAt: _createdAt, updatedAt: _updatedAt, authorId: _authorId, ...fields } = target;
      const payload = { ...fields, status, expectedRevision: revision } as PlayDiagramInput;
      const saved = await api.savePlayDiagram(payload, diagramId || undefined);
      setDiagrams((current) => [saved, ...current.filter((item) => item.diagramId !== saved.diagramId)]);
      setEditor({ diagram: saved, past: [], future: [] });
      setRevisionConflict(false);
      setNotice(status === 'READY' ? tr('Jogada pronta salva com 11 posições nomeadas por lado.') : tr('Rascunho salvo.'));
    } catch (reason) {
      setRevisionConflict(Boolean(reason && typeof reason === 'object' && 'httpStatus' in reason &&
        (reason as { httpStatus?: number }).httpStatus === 409));
      setError(reason instanceof Error ? reason.message : tr('Não foi possível salvar. O desenho continua aberto.'));
    } finally {
      setSaving(false);
    }
  };

  const saveTemplate = async (name: string, source: string, side: PlaySide, unitForTemplate: PlayUnit) => {
    setError('');
    try {
      const payload: FormationTemplateInput = {
        teamId: teamId.trim(), unit: unitForTemplate, name,
        orientation: 'NORMAL', side, source, status: 'COACH_REVIEWED', expectedRevision: 0
      };
      const saved = await api.saveFormationTemplate(payload);
      setTemplates((current) => [saved, ...current]);
      setNotice(fill(tr('Modelo “{name}” salvo como referência revisada pela comissão.'), { name: saved.name }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Não foi possível salvar o modelo.'));
    }
  };

  const saveInstall = async (install: PlayInstall): Promise<PlayInstall> => {
    const { installId, revision, createdAt: _createdAt, updatedAt: _updatedAt, authorId: _authorId, ...fields } = install;
    const payload: PlayInstallInput = { ...fields, expectedRevision: revision };
    const saved = await api.savePlayInstall(payload, installId || undefined);
    setInstalls((current) => [saved, ...current.filter((item) => item.installId !== saved.installId)]);
    return saved;
  };

  const archive = async (diagram: PlayDiagram) => {
    try {
      const { diagramId, revision, createdAt: _createdAt, updatedAt: _updatedAt, authorId: _authorId, ...fields } = diagram;
      const status = diagram.status === 'ARCHIVED' ? 'DRAFT' : 'ARCHIVED';
      const saved = await api.savePlayDiagram({ ...fields, status, expectedRevision: revision }, diagramId);
      setDiagrams((current) => current.map((item) => item.diagramId === saved.diagramId ? saved : item));
      setNotice(status === 'ARCHIVED' ? tr('Jogada arquivada. Installs que já a usam continuam preservados.') : tr('Jogada restaurada à biblioteca ativa.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Falha ao arquivar jogada.'));
    }
  };

  const importLegacy = async (source: PlayDiagram) => {
    const { diagramId: _diagramId, revision: _revision, createdAt: _createdAt, updatedAt: _updatedAt, authorId: _authorId, ...fields } = source;
    const saved = await api.savePlayDiagram({ ...fields, expectedRevision: 0 } as PlayDiagramInput);
    setDiagrams((current) => [saved, ...current]);
    setNotice(fill(tr('“{name}” foi importada como rascunho. Complete e confira os dois lados antes de torná-la pronta.'), { name: saved.name }));
  };

  const duplicate = (diagram: PlayDiagram) => {
    const copy = structuredClone(diagram);
    copy.fieldPosition ??= getZoneAnchoredFieldPosition(copy.fieldZone ?? 'UNKNOWN');
    setEditor({
      diagram: {
        ...copy,
        diagramId: '',
        name: fill(tr('{name} cópia'), { name: diagram.name }),
        status: 'DRAFT',
        revision: 0,
        createdAt: undefined,
        updatedAt: undefined,
        authorId: undefined
      },
      past: [],
      future: []
    });
  };

  const exportSvg = () => {
    const svg = document.querySelector('svg[data-playbook-field="true"]');
    if (!svg) return;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const baseName = (editor?.diagram.name || 'jogada').replace(/[^a-z0-9-_]+/gi, '-');
    anchor.href = url;
    anchor.download = `${baseName}.svg`;
    anchor.click();
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 2000;
      canvas.height = 920;
      const context = canvas.getContext('2d');
      if (!context) { URL.revokeObjectURL(url); return; }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((png) => {
        if (png) {
          const pngUrl = URL.createObjectURL(png);
          const pngLink = document.createElement('a');
          pngLink.href = pngUrl;
          pngLink.download = `${baseName}.png`;
          pngLink.click();
          URL.revokeObjectURL(pngUrl);
        }
        URL.revokeObjectURL(url);
      }, 'image/png');
    };
    image.onerror = () => URL.revokeObjectURL(url);
    image.src = url;
  };

  if (editor) return (
    <div className="flex h-full min-h-0 flex-col">
      {error && <div role="alert" className="m-3 flex flex-wrap items-center gap-3 rounded-xl border border-rose-800 bg-rose-950/70 px-4 py-2 text-sm text-rose-200">
        <span className="min-w-0 flex-1">{error}</span>
        {revisionConflict && <button onClick={() => {
          const copy = { ...editor.diagram, diagramId: '', revision: 0, status: 'DRAFT' as const };
          setEditor({ diagram: copy, past: [], future: [] });
          void saveDiagram('DRAFT', copy);
        }} className="min-h-11 rounded border sm:min-h-9 border-rose-700 px-3 text-xs">{tr('Salvar como cópia')}</button>}
        {revisionConflict && <button onClick={async () => {
          const latest = await api.getPlayDiagrams(teamId.trim());
          const found = latest.find((item) => item.diagramId === editor.diagram.diagramId);
          if (found) { setDiagrams(latest); edit(found); setError(''); setRevisionConflict(false); }
        }} className="min-h-11 rounded border sm:min-h-9 border-white/15 px-3 text-xs">{tr('Carregar versão atual')}</button>}
      </div>}
      {notice && <div role="status" className="m-3 rounded-xl border border-emerald-800 bg-emerald-950/60 px-4 py-2 text-sm text-emerald-200">{notice}</div>}
      <PlayDiagramEditor
        state={editor}
        dispatch={(action) => setEditor((current) => current ? playDiagramReducer(current, action) : current)}
        templates={templates}
        saving={saving}
        teamColor={activeTeam?.primaryColor}
        onSave={() => void saveDiagram('READY')}
        onSaveDraft={() => void saveDiagram('DRAFT')}
        onSaveTemplate={saveTemplate}
        onExport={exportSvg}
        onBack={() => { setEditor(null); setError(''); void load(); }}
      />
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {showLegacyImport && <LegacyPlayImport teamId={teamId.trim()} onImport={importLegacy} onClose={() => setShowLegacyImport(false)} />}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 bg-slate-900/60 px-4 py-3">
        <div className="flex flex-wrap items-end gap-3">
          {teams.length > 1 ? <label className="text-xs font-bold uppercase tracking-wider text-slate-400">{tr('Equipe ativa')}
            <select value={teamId} onChange={(event) => selectTeam(event.target.value)} className="mt-1 block min-h-11 min-w-56 sm:min-h-10 rounded-xl border border-white/15 bg-slate-950 px-3 text-sm text-white">
              {teams.map(({ team }) => <option key={team.teamId} value={team.teamId}>{team.name}</option>)}
            </select>
          </label> : <span className="text-sm font-semibold text-white">{activeTeam?.name}</span>}
          <span className="inline-flex items-center gap-2 text-xs text-slate-500"><span className="h-4 w-4 rounded border border-white/20" style={{ backgroundColor: activeTeam?.primaryColor ?? '#1e293b' }} />{tr('Equipe compartilhada · acesso validado pelo servidor')}</span>
        </div>
        <div className="flex gap-2">
          {(['PLAYS', 'INSTALLS'] as StudioSection[]).map((value) => (
            <button key={value} onClick={() => setSection(value)} aria-pressed={section === value}
              className={`min-h-11 rounded-xl px-4 text-xs font-bold sm:min-h-10 ${section === value ? 'bg-cyan-900 text-cyan-100' : 'border border-white/15 text-slate-400'}`}>
              {value === 'PLAYS' ? tr('Jogadas') : tr('Installs')}
            </button>
          ))}
        </div>
      </div>
      {error && <div role="alert" className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-rose-800 bg-rose-950/70 px-4 py-3 text-sm text-rose-200"><ShieldAlert className="h-4 w-4" />{error}<button className="ml-auto underline" onClick={() => void load()}>{tr('Tentar novamente')}</button></div>}
      {notice && <div role="status" className="mx-4 mt-3 rounded-xl border border-emerald-800 bg-emerald-950/60 px-4 py-2 text-sm text-emerald-200">{notice}</div>}
      {loading ? <div className="w-full"><PageSkeleton label={tr('Carregando playbook…')} variant="cards" /></div> : section === 'PLAYS' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap gap-2 border-b border-white/10 bg-slate-950 px-4 py-2">
            {units.map((item) => <button key={item.value} onClick={() => setUnit(item.value)} aria-pressed={unit === item.value}
              className={`min-h-11 rounded-xl px-4 text-xs font-bold sm:min-h-10 ${unit === item.value ? 'border border-cyan-700 bg-cyan-950/50 text-cyan-200' : 'text-slate-400'}`}>{tr(item.label)}</button>)}
          </div>
          <PlayLibrary diagrams={diagrams} unit={unit} query={query} onQueryChange={setQuery} onCreate={create}
            onEdit={edit} onArchive={(diagram) => void archive(diagram)} onDuplicate={duplicate}
            onImportLegacy={() => setShowLegacyImport(true)} readOnly={readOnly} />
        </div>
      ) : <InstallBuilder teamId={teamId.trim()} teamColor={activeTeam?.primaryColor} diagrams={diagrams} installs={installs} onSave={saveInstall} readOnly={readOnly} />}
    </div>
  );
};
