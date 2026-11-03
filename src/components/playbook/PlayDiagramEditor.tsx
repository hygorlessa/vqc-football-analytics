import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Download, Redo2, RotateCcw, Save, Undo2, UserPlus } from 'lucide-react';
import type { FormationTemplate, PlayDiagram, PlayRoute, PlayRouteEnd, PlayRoutePattern, PlaySide, PlayUnit, PlayFieldZone, PlayFieldHashProfile } from '../../../server/playbooks/playDiagram';
import { assessPlayDiagramReadiness } from '../../../server/playbooks/playDiagram';
import { assessAuthoredFormationCompatibility } from '../../../server/playbooks/formationCompatibility';
import { fill } from '../../../shared/i18n';
import { useLocale } from '../../i18n/LocaleContext';
import type { PlayEditorAction, PlayEditorState } from './playDiagramState';
import { TacticalFieldSvg } from './TacticalFieldSvg';
import { getFormationReferenceTemplates } from './formationReferenceTemplates';
import { buildPassingConceptRoutes, buildPredefinedRoute, isEligibleRouteReceiver, PASSING_CONCEPTS, ROUTE_PRESETS, type PassingRole } from './playDiagramRoutes';
import { appendRoutePoint, beginRouteDraftFromPlayerClick, completeRouteDraft, duplicateRouteForPlayer, resolvePlayEditorShortcut, type RouteDraft } from './playDiagramTools';
import { getFieldZoneTerritory, isFieldPositionCompatibleWithZone } from './playFieldMarkings';

interface Props {
  state: PlayEditorState;
  dispatch: React.Dispatch<PlayEditorAction>;
  templates: FormationTemplate[];
  saving: boolean;
  teamColor?: string;
  onSave: () => void;
  onSaveDraft: () => void;
  onSaveTemplate: (name: string, source: string, side: PlaySide, unit: PlayUnit) => Promise<void>;
  onExport: () => void;
  onBack: () => void;
}

const DISTRIBUTIONS = ['0X3', '3X0', '0X4', '4X0', '0X5', '5X0', '1X1', '1X2', '2X1', '1X3', '3X1', '2X2', '2X3', '3X2', '1X4', '4X1'] as const;
const FIELD_ZONE_LABELS: Record<PlayFieldZone, string> = {
  UNKNOWN: 'Não informado',
  'BACKED UP': 'Backed Up',
  OWN: 'Own Territory',
  MIDFIELD: 'Midfield',
  'PLUS TERRITORY': 'Plus Territory',
  'FRINGE ZONE': 'Fringe Zone',
  'RED ZONE': 'Red Zone',
  'HIGH RED ZONE': 'High Red Zone',
  'LOW RED ZONE': 'Low Red Zone',
  'GOAL LINE': 'Goal Line'
};
const FIELD_HASH_PROFILE_LABELS: Record<PlayFieldHashProfile, string> = {
  NCAA: 'College · 40 ft entre hashes',
  NFL: 'NFL · 18 ft 6 in entre hashes',
  NFHS: 'High School · 53 ft 4 in entre hashes'
};

export const PlayDiagramEditor: React.FC<Props> = ({
  state, dispatch, templates, saving, teamColor, onSave, onSaveDraft, onSaveTemplate, onExport, onBack
}) => {
  const { t: tr } = useLocale();
  const { diagram } = state;
  const readiness = useMemo(() => assessPlayDiagramReadiness(diagram), [diagram]);
  const [templateName, setTemplateName] = useState('');
  const [templateSource, setTemplateSource] = useState(() => tr('Revisado pela comissão técnica'));
  const [pendingPlacement, setPendingPlacement] = useState<{ side: 'own' | 'opponent'; playerId: string } | null>(null);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [fieldExpanded, setFieldExpanded] = useState(false);
  const [fieldPositionSide, setFieldPositionSide] = useState<'ATTACK' | 'DEFENSE'>('ATTACK');
  const [fieldYardInput, setFieldYardInput] = useState(diagram.fieldPosition ? String(diagram.fieldPosition.yardline) : '');
  const [routeStyle, setRouteStyle] = useState<PlayRoute['style']>('ROUTE');
  const [linePattern, setLinePattern] = useState<PlayRoutePattern>('SOLID');
  const [lineEnd, setLineEnd] = useState<PlayRouteEnd>('ARROW');
  const [routeToolArmed, setRouteToolArmed] = useState(false);
  const [routeDraft, setRouteDraft] = useState<RouteDraft | null>(null);
  const [conceptNotice, setConceptNotice] = useState('');
  const [routeCopyNotice, setRouteCopyNotice] = useState('');
  useEffect(() => {
    setFieldYardInput(diagram.fieldPosition ? String(diagram.fieldPosition.yardline) : '');
    if (diagram.fieldPosition) setFieldPositionSide(diagram.fieldPosition.side);
  }, [diagram.fieldPosition?.side, diagram.fieldPosition?.yardline]);
  useEffect(() => {
    const territory = getFieldZoneTerritory(diagram.fieldZone ?? 'UNKNOWN');
    if (territory) setFieldPositionSide(territory);
    if (diagram.fieldZone === 'MIDFIELD') {
      setFieldPositionSide('ATTACK');
      setFieldYardInput('50');
    }
  }, [diagram.fieldZone]);
  const deleteSelectedRoute = useCallback(() => {
    if (!selectedRouteId || routeDraft) return;
    dispatch({ type: 'REMOVE_ROUTE', routeId: selectedRouteId });
    setSelectedRouteId(null);
    setConceptNotice('');
  }, [dispatch, routeDraft, selectedRouteId]);
  useEffect(() => {
    if (!selectedRouteId) return;
    const route = diagram.routes.find((item) => item.routeId === selectedRouteId);
    if (!route) {
      setSelectedRouteId(null);
      return;
    }
    setRouteStyle(route.style);
    setLinePattern(route.linePattern ?? (route.style === 'MOTION' ? 'DASHED' : 'SOLID'));
    setLineEnd(route.lineEnd ?? (route.style === 'BLOCK' ? 'BLOCK' : 'ARROW'));
  }, [diagram.routes, selectedRouteId]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const editableTarget = target instanceof HTMLElement && (
        target.isContentEditable || Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
      );
      const shortcut = resolvePlayEditorShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        editableTarget
      });
      if (!shortcut) return;
      if (shortcut === 'DELETE' && (!selectedRouteId || routeDraft)) return;
      event.preventDefault();
      switch (shortcut) {
        case 'UNDO':
          if (state.past.length) { dispatch({ type: 'UNDO' }); setConceptNotice(''); }
          break;
        case 'REDO':
          if (state.future.length) { dispatch({ type: 'REDO' }); setConceptNotice(''); }
          break;
        case 'DRAW':
          setPendingPlacement(null);
          setRouteToolArmed(true);
          setSelectedRouteId(null);
          break;
        case 'SELECT':
          setRouteToolArmed(false);
          setRouteDraft(null);
          setPendingPlacement(null);
          break;
        case 'DELETE':
          deleteSelectedRoute();
          break;
        case 'CANCEL':
          if (fieldExpanded) setFieldExpanded(false);
          else if (routeDraft) setRouteDraft(null);
          else if (routeToolArmed) setRouteToolArmed(false);
          else if (pendingPlacement) setPendingPlacement(null);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteSelectedRoute, dispatch, fieldExpanded, pendingPlacement, routeDraft, routeToolArmed, selectedRouteId, state.future.length, state.past.length]);
  const offenseSide = diagram.unit === 'OFFENSE' ? diagram.own : diagram.opponent;
  const compatibility = assessAuthoredFormationCompatibility({
    unit: diagram.unit,
    formationName: offenseSide.formationName,
    receiverDistribution: offenseSide.receiverDistribution,
    side: offenseSide
  });
  const sideUnit = (side: 'own' | 'opponent'): PlayUnit => diagram.unit === 'SPECIAL_TEAMS'
    ? 'SPECIAL_TEAMS'
    : side === 'own' ? diagram.unit : diagram.unit === 'OFFENSE' ? 'DEFENSE' : 'OFFENSE';

  const addPlayer = (side: 'own' | 'opponent') => {
    if (diagram[side].players.length >= 11) return;
    const playerId = crypto.randomUUID();
    dispatch({
      type: 'ADD_PLAYER',
      side,
      player: { playerId, label: '', position: '', x: null, y: null }
    });
    setPendingPlacement({ side, playerId });
  };

  const applyTemplate = (side: 'own' | 'opponent', template: FormationTemplate) => {
    if (diagram[side].players.length > 0 && !window.confirm(
      fill(tr('Substituir o alinhamento atual {side} por “{name}”? As rotas dos jogadores substituídos serão removidas; o outro lado será mantido.'),
        { side: side === 'own' ? tr('da nossa equipe') : tr('do adversário'), name: template.name })
    )) return;
    const players = template.side.players.map((player) => ({
      ...player,
      playerId: crypto.randomUUID(),
      x: player.x === null ? null : template.orientation === 'MIRRORED' ? 1 - player.x : player.x
    }));
    dispatch({
      type: 'REPLACE_SIDE',
      side,
      value: {
        ...template.side,
        players,
        classificationEvidence: {
          source: 'COACH_AUTHORED',
          status: 'COACH_REVIEWED',
          note: `Modelo revisado: ${template.name}`
        }
      }
    });
  };

  const applyReferenceTemplate = (side: 'own' | 'opponent', templateId: string) => {
    const template = getFormationReferenceTemplates(sideUnit(side)).find((item) => item.templateId === templateId);
    if (!template) return;
    if (diagram[side].players.length > 0 && !window.confirm(
      fill(tr('Substituir o alinhamento atual {side} por “{name}”? As rotas dos jogadores substituídos serão removidas; o outro lado será mantido.'),
        { side: side === 'own' ? tr('da nossa equipe') : tr('do adversário'), name: template.name })
    )) return;
    dispatch({
      type: 'REPLACE_SIDE', side,
      value: {
        ...template.side,
        players: template.side.players.map((player) => ({ ...player, playerId: crypto.randomUUID() }))
      }
    });
    setSelectedPlayerId(null);
    setSelectedRouteId(null);
    setRouteDraft(null);
  };

  const routeSource = selectedPlayerId
    ? (['own', 'opponent'] as const).flatMap((side) => diagram[side].players.map((player) => ({ side, player })))
      .find((entry) => entry.player.playerId === selectedPlayerId) || null
    : null;
  const selectedRoute = diagram.routes.find((route) => route.routeId === selectedRouteId) || null;

  const addPredefinedRoute = (presetId: string) => {
    if (!routeSource) return;
    const route = buildPredefinedRoute(presetId, routeSource.player, crypto.randomUUID());
    if (!route) return;
    setConceptNotice('');
    dispatch({ type: 'ADD_ROUTE', route });
    setSelectedRouteId(route.routeId);
    setRouteStyle('ROUTE');
    setLinePattern('SOLID');
    setLineEnd('ARROW');
  };

  const applyPassingConcept = (conceptId: string) => {
    const concept = PASSING_CONCEPTS.find(({ id }) => id === conceptId);
    if (!concept) return;
    const result = buildPassingConceptRoutes(conceptId, diagram.own.players, (role: PassingRole) => crypto.randomUUID());
    if (!result.routes.length) {
      setConceptNotice(tr('Posicione ao menos um jogador identificado como X, H, Y, Z ou RB para gerar as rotas.'));
      return;
    }
    const targetPlayerIds = result.routes.map(({ playerId }) => playerId);
    const replacedRoutes = diagram.routes.filter((route) => targetPlayerIds.includes(route.playerId));
    if (replacedRoutes.length && !window.confirm(
      fill(tr('Aplicar {concept} substituirá as rotas existentes dos jogadores incluídos. O restante do desenho será preservado. Deseja continuar?'), { concept: concept.name })
    )) return;
    dispatch({ type: 'REPLACE_PLAYER_ROUTES', playerIds: targetPlayerIds, routes: result.routes });
    setSelectedRouteId(null);
    setRouteDraft(null);
    setRouteToolArmed(false);
    const missingNote = result.missingRoles.length ? fill(tr(' · sem jogador posicionado: {roles}'), { roles: result.missingRoles.join(', ') }) : '';
    setConceptNotice(fill(tr('{concept}: {count} rotas geradas{missing}. Revise e ajuste com a comissão.'), { concept: concept.name, count: result.routes.length, missing: missingNote }));
  };

  const handleSelectPlayer = (playerId: string) => {
    setSelectedPlayerId(playerId);
    if (!routeToolArmed) return;
    const source = (['own', 'opponent'] as const).flatMap((side) => diagram[side].players.map((player) => ({ side, player })))
      .find((entry) => entry.player.playerId === playerId);
    if (!source) return;
    const draft = beginRouteDraftFromPlayerClick(true, source.side, source.player, routeStyle, linePattern, lineEnd);
    if (!draft) return;
    setRouteDraft(draft);
    setRouteToolArmed(false);
    setSelectedRouteId(null);
  };

  const finishRouteDrawing = () => {
    if (!routeDraft) return;
    const route = completeRouteDraft(routeDraft, crypto.randomUUID());
    if (!route) return;
    setConceptNotice('');
    dispatch({ type: 'ADD_ROUTE', route });
    setSelectedRouteId(route.routeId);
    setRouteDraft(null);
  };

  const duplicateSelectedRoute = (playerId: string) => {
    const target = [...diagram.own.players, ...diagram.opponent.players].find((player) => player.playerId === playerId);
    if (!selectedRoute || !target) return;
    const duplicate = duplicateRouteForPlayer(selectedRoute, target, crypto.randomUUID());
    if (!duplicate) {
      setRouteCopyNotice(tr('A trajetória não cabe no campo a partir da posição desse jogador. Ajuste a posição ou copie para outro jogador.'));
      return;
    }
    dispatch({ type: 'ADD_ROUTE', route: duplicate });
    setSelectedRouteId(duplicate.routeId);
    setSelectedPlayerId(target.playerId);
    setRouteCopyNotice('');
  };

  const selectLinePattern = (pattern: PlayRoutePattern) => {
    setLinePattern(pattern);
    setRouteDraft((draft) => draft ? { ...draft, linePattern: pattern } : draft);
    if (!routeDraft && selectedRouteId) dispatch({ type: 'SET_ROUTE_APPEARANCE', routeId: selectedRouteId, linePattern: pattern });
  };

  const selectLineEnd = (end: PlayRouteEnd) => {
    setLineEnd(end);
    setRouteDraft((draft) => draft ? { ...draft, lineEnd: end } : draft);
    if (!routeDraft && selectedRouteId) dispatch({ type: 'SET_ROUTE_APPEARANCE', routeId: selectedRouteId, lineEnd: end });
  };

  const selectRouteStyle = (style: PlayRoute['style']) => {
    setRouteStyle(style);
    const defaultPattern = style === 'MOTION' ? 'DASHED' : 'SOLID';
    const defaultEnd = style === 'BLOCK' ? 'BLOCK' : 'ARROW';
    setLinePattern(defaultPattern);
    setLineEnd(defaultEnd);
    if (selectedRouteId) dispatch({
      type: 'SET_ROUTE_APPEARANCE', routeId: selectedRouteId, style,
      linePattern: defaultPattern, lineEnd: defaultEnd
    });
  };

  const handleSelectRoute = (routeId: string) => {
    setRouteCopyNotice('');
    if (!routeId) {
      setSelectedRouteId(null);
      return;
    }
    setSelectedRouteId(routeId);
    const route = diagram.routes.find((item) => item.routeId === routeId);
    if (!route) return;
    setRouteStyle(route.style);
    setLinePattern(route.linePattern ?? (route.style === 'MOTION' ? 'DASHED' : 'SOLID'));
    setLineEnd(route.lineEnd ?? (route.style === 'BLOCK' ? 'BLOCK' : 'ARROW'));
  };

  const handleDraftPoint = (point: { x: number; y: number }, modifiers: { shiftKey: boolean; altKey: boolean }) => {
    if (!routeDraft) return;
    const pattern = modifiers.altKey ? 'ZIGZAG' : modifiers.shiftKey ? 'DASHED' : linePattern;
    if (modifiers.altKey || modifiers.shiftKey) setLinePattern(pattern);
    setRouteDraft({ ...appendRoutePoint(routeDraft, point.x, point.y), linePattern: pattern, lineEnd });
  };

  const playerFields = (side: 'own' | 'opponent', title: string, tone: string) => (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h3 className={`text-sm font-bold ${tone}`}>{title}</h3>
          <p className="text-[11px] text-slate-400">{fill(tr('{count}/11 jogadores'), { count: diagram[side].players.length })}</p>
        </div>
        <button type="button" disabled={diagram[side].players.length >= 11} onClick={() => addPlayer(side)}
          className="flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs text-slate-100 disabled:opacity-40">
          <UserPlus className="h-4 w-4" /> {tr('Adicionar')}
        </button>
      </div>
      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto]">
        <select aria-label={fill(tr('Aplicar modelo revisado a: {title}'), { title })} value="" onChange={(event) => {
          const item = templates.find((template) => template.templateId === event.target.value);
          if (item) applyTemplate(side, item);
        }} className="min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs text-white">
          <option value="">{tr('Aplicar modelo da equipe…')}</option>
          {templates.filter((template) => template.unit === sideUnit(side) && template.status === 'COACH_REVIEWED').map((template) => (
            <option key={template.templateId} value={template.templateId}>{template.name} · {template.unit}</option>
          ))}
        </select>
        <select aria-label={fill(tr('Aplicar estrutura de referência a: {title}'), { title })} value="" onChange={(event) => applyReferenceTemplate(side, event.target.value)}
          className="min-h-10 rounded-lg border border-amber-900/70 bg-slate-950 px-2 text-xs text-amber-100">
          <option value="">{tr('Estruturas de referência do VQC…')}</option>
          {getFormationReferenceTemplates(sideUnit(side)).length === 0
            ? <option value="" disabled>{tr('Sem referências nesta unidade; criar manualmente')}</option>
            : getFormationReferenceTemplates(sideUnit(side)).map((template) => (
              <option key={template.templateId} value={template.templateId}>{fill(tr('{name} · revisar'), { name: template.name })}</option>
            ))}
        </select>
        <input
          aria-label={fill(tr('Nome da formação: {title}'), { title })}
          list={`formations-${side}`}
          value={diagram[side].formationName || ''}
          placeholder={tr('Formação (informada pelo treinador)')}
          onChange={(event) => dispatch({
            type: 'SET_FORMATION', side, formationName: event.target.value || null,
            receiverDistribution: diagram[side].receiverDistribution
          })}
          className="min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs text-white"
        />
        <datalist id={`formations-${side}`}>
          {(sideUnit(side) === 'OFFENSE'
            ? ['2 SPREAD', 'DOUBLES', 'TRIPS LEFT', 'TRIPS RIGHT', 'BUNCH', 'STACK', 'TREY']
            : []
          ).map((name) => <option key={name} value={name} />)}
        </datalist>
        {sideUnit(side) === 'OFFENSE' && (
          <select aria-label={fill(tr('Distribuição de recebedores: {title}'), { title })}
            value={diagram[side].receiverDistribution || ''}
            onChange={(event) => dispatch({
              type: 'SET_FORMATION', side, formationName: diagram[side].formationName,
              receiverDistribution: event.target.value ? event.target.value as PlaySide['receiverDistribution'] : null
            })}
            className="min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs text-white sm:col-span-2">
            <option value="">{tr('Distribuição declarada (opcional)')}</option>
            {DISTRIBUTIONS.map((value) => <option key={value} value={value}>{value.replace('X', '×')}</option>)}
          </select>
        )}
      </div>
      <div className="max-h-64 space-y-2 overflow-auto pr-1">
        {diagram[side].players.map((player) => (
          <div key={player.playerId} className="grid grid-cols-[1fr_1fr_auto_auto] gap-2">
            <input aria-label={fill(tr('Nome do jogador {title} {name}'), { title, name: player.label || tr('novo') })} maxLength={40}
              value={player.label} placeholder={tr('Nome / número')}
              onChange={(event) => dispatch({ type: 'RENAME_PLAYER', side, playerId: player.playerId, label: event.target.value, position: player.position })}
              className="min-h-10 min-w-0 rounded border border-slate-700 bg-slate-950 px-2 text-xs text-white" />
            <input aria-label={fill(tr('Posição {title} {name}'), { title, name: player.label || tr('novo') })} maxLength={32}
              value={player.position} placeholder={tr('Posição')}
              onChange={(event) => dispatch({ type: 'RENAME_PLAYER', side, playerId: player.playerId, label: player.label, position: event.target.value })}
              className="min-h-10 min-w-0 rounded border border-slate-700 bg-slate-950 px-2 text-xs text-white" />
            <button type="button" aria-label={fill(tr('Remover {name}'), { name: player.label || tr('jogador') })} onClick={() => dispatch({ type: 'REMOVE_PLAYER', side, playerId: player.playerId })}
              className="h-10 w-10 rounded border border-rose-900/70 text-rose-300">×</button>
            <button type="button" onClick={() => setPendingPlacement({ side, playerId: player.playerId })}
              className={`min-h-10 rounded border px-2 text-[10px] ${player.x === null || player.y === null ? 'border-amber-800 text-amber-200' : 'border-slate-700 text-slate-400'}`}>
              {player.x === null || player.y === null ? tr('Posicionar') : tr('Mover')}
            </button>
          </div>
        ))}
      </div>
      {diagram[side].players.length === 11 && diagram[side].players.every((player) =>
        player.label.trim() && player.position.trim() && player.x !== null && player.y !== null
      ) && (
        <div className="mt-3 flex gap-2">
          <input value={templateName} onChange={(event) => setTemplateName(event.target.value)}
            aria-label={fill(tr('Nome do modelo de {title}'), { title })} placeholder={tr('Nome para salvar como modelo revisado')}
            className="min-h-10 min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 text-xs text-white" />
          <button type="button" onClick={() => {
            if (!templateName.trim()) return;
            void onSaveTemplate(templateName.trim(), templateSource, diagram[side], sideUnit(side));
            setTemplateName('');
          }} className="min-h-10 rounded border border-indigo-700 px-3 text-xs text-indigo-200">{tr('Salvar modelo')}</button>
        </div>
      )}
      <label className="mt-2 block text-[10px] text-slate-500">{tr('Fonte/revisão humana do modelo')}</label>
      <input value={templateSource} onChange={(event) => setTemplateSource(event.target.value)}
        className="mt-1 min-h-9 w-full rounded border border-slate-800 bg-slate-950 px-2 text-xs text-slate-300" />
    </section>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-[#060d1f] p-4 text-slate-100 lg:p-6">
      <div className="mx-auto w-full max-w-[1500px]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button onClick={onBack} className="min-h-10 rounded-lg border border-slate-700 px-3 text-xs">{tr('← Jogadas')}</button>
            <div>
              <h1 className="text-xl font-black tracking-tight text-white">{tr('Editor de jogada')}</h1>
              <p className="text-xs text-slate-400">{fill(tr('{unit} · revisão {revision}'), { unit: diagram.unit.replace('_', ' '), revision: diagram.revision || tr('nova') })}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
          <button type="button" aria-label={tr('Desfazer')} title={tr('Desfazer (Ctrl/Cmd+Z)')} disabled={!state.past.length} onClick={() => { dispatch({ type: 'UNDO' }); setConceptNotice(''); }} className="min-h-10 rounded-lg border border-slate-700 p-2 disabled:opacity-40"><Undo2 className="h-4 w-4" /></button>
          <button type="button" aria-label={tr('Refazer')} title={tr('Refazer (Ctrl/Cmd+Y)')} disabled={!state.future.length} onClick={() => { dispatch({ type: 'REDO' }); setConceptNotice(''); }} className="min-h-10 rounded-lg border border-slate-700 p-2 disabled:opacity-40"><Redo2 className="h-4 w-4" /></button>
          <button type="button" onClick={() => { dispatch({ type: 'MIRROR' }); setConceptNotice(''); }} className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs"><ArrowLeftRight className="h-4 w-4" /> {tr('Espelhar')}</button>
            <button type="button" onClick={onExport} className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs"><Download className="h-4 w-4" /> {tr('Exportar SVG + PNG')}</button>
            <button type="button" disabled={saving} onClick={onSaveDraft}
              className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs text-slate-300 disabled:opacity-40">
              <Save className="h-4 w-4" /> {tr('Salvar rascunho')}
            </button>
            <button type="button" disabled={!readiness.ready || saving} onClick={onSave}
              className="flex min-h-10 items-center gap-2 rounded-lg bg-cyan-700 px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
              <Save className="h-4 w-4" /> {saving ? tr('Salvando…') : tr('Salvar jogada pronta')}
            </button>
          </div>
        </div>
        <div className="mb-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(220px,0.5fr)]">
          <label className="text-xs text-slate-400">{tr('Nome da jogada')}
            <input value={diagram.name} onChange={(event) => dispatch({ type: 'SET_NAME', name: event.target.value })}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white" />
          </label>
          <label className="text-xs text-slate-400">{tr('Notas e coaching points')}
            <input value={diagram.notes} onChange={(event) => dispatch({ type: 'SET_NOTES', notes: event.target.value })}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white" />
          </label>
        </div>
        <div className="mb-3 rounded-lg border px-3 py-2 text-xs">
          <strong className="text-slate-100">{fill(tr('Completude: nossa equipe {own}/11 · adversário {opponent}/11.'), { own: readiness.ownCount, opponent: readiness.opponentCount })}</strong>
          <span className="ml-2 text-slate-400">{tr('A contagem confirma 11 posições por lado; não certifica legalidade nem alinhamento tático.')}</span>
          {diagram.unit !== 'SPECIAL_TEAMS' && (
            <span className={`ml-2 font-semibold ${compatibility.status === 'MATCH' ? 'text-emerald-300' : compatibility.status === 'CONFLICT' ? 'text-amber-300' : 'text-slate-400'}`}>
              {tr('Alinhamento ofensivo desenhado:')} {compatibility.derivedDistribution ? `${compatibility.derivedDistribution.replace('X', '×')} · ${compatibility.status === 'MATCH' ? tr('nome compatível') : compatibility.status === 'CONFLICT' ? tr('nome/distribuição em conflito') : tr('nome não informado')}` : tr('não classificado — complete as posições LT/LG/C/RG/RT, QB e 5 elegíveis')}
            </span>
          )}
        </div>
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.72fr)]">
          <div className={fieldExpanded
            ? 'fixed inset-3 z-50 flex flex-col overflow-y-auto rounded-2xl border border-slate-700 bg-[#060d1f] p-4 shadow-2xl'
            : 'rounded-2xl border border-slate-800 bg-slate-900/60 p-3'}>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
              <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-cyan-200">{tr('Região do campo')}
                <select aria-label={tr('Região do campo')} value={diagram.fieldZone ?? 'UNKNOWN'}
                  onChange={(event) => {
                    const fieldZone = event.target.value as PlayFieldZone;
                    const territory = getFieldZoneTerritory(fieldZone);
                    if (territory) setFieldPositionSide(territory);
                    dispatch({ type: 'SET_FIELD_ZONE', fieldZone });
                  }}
                  className="mt-1 block min-h-10 min-w-48 rounded border border-cyan-950 bg-slate-950 px-3 text-xs normal-case tracking-normal text-slate-100">
                  {(Object.keys(FIELD_ZONE_LABELS) as PlayFieldZone[]).map((zone) => <option key={zone} value={zone}>{tr(FIELD_ZONE_LABELS[zone])}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-cyan-200">{tr('Padrão das hashes')}
                <select aria-label={tr('Padrão das hashes')} value={diagram.fieldHashProfile ?? 'NCAA'}
                  onChange={(event) => dispatch({ type: 'SET_FIELD_HASH_PROFILE', profile: event.target.value as PlayFieldHashProfile })}
                  className="mt-1 block min-h-10 min-w-52 rounded border border-cyan-950 bg-slate-950 px-3 text-xs normal-case tracking-normal text-slate-100">
                  {(Object.keys(FIELD_HASH_PROFILE_LABELS) as PlayFieldHashProfile[]).map((profile) => <option key={profile} value={profile}>{tr(FIELD_HASH_PROFILE_LABELS[profile])}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-cyan-200">{tr('Jarda da bola')}
                <span className="mt-1 flex min-h-10">
                  <select aria-label={tr('Território da bola')} value={diagram.fieldPosition?.side ?? fieldPositionSide}
                    onChange={(event) => {
                      const side = event.target.value as 'ATTACK' | 'DEFENSE';
                      setFieldPositionSide(side);
                      if (diagram.fieldPosition) dispatch({ type: 'SET_FIELD_POSITION', fieldPosition: { ...diagram.fieldPosition, side } });
                    }}
                    className="rounded-l border border-r-0 border-cyan-950 bg-slate-950 px-2 text-xs normal-case tracking-normal text-slate-100">
                    <option value="ATTACK">{tr('Território do ataque')}</option>
                    <option value="DEFENSE">{tr('Território da defesa')}</option>
                  </select>
                  <input aria-label={tr('Número da jarda da bola')} type="number" inputMode="numeric" min={1} max={50} step={1}
                    placeholder="—" value={fieldYardInput}
                    onChange={(event) => {
                      const value = event.target.value;
                      setFieldYardInput(value);
                      if (!value) dispatch({ type: 'SET_FIELD_POSITION', fieldPosition: null });
                      else {
                        const yardline = Number(value);
                        if (Number.isInteger(yardline) && yardline >= 1 && yardline <= 50) {
                          dispatch({ type: 'SET_FIELD_POSITION', fieldPosition: { side: diagram.fieldPosition?.side ?? fieldPositionSide, yardline } });
                        }
                      }
                    }}
                    className="w-16 rounded-r border border-cyan-950 bg-slate-950 px-2 text-sm normal-case tracking-normal text-slate-100" />
                </span>
              </label>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-[10px] ${diagram.fieldPosition && !isFieldPositionCompatibleWithZone(diagram.fieldZone ?? 'UNKNOWN', diagram.fieldPosition) ? 'text-amber-300' : 'text-slate-500'}`}>
                  {diagram.fieldPosition && !isFieldPositionCompatibleWithZone(diagram.fieldZone ?? 'UNKNOWN', diagram.fieldPosition)
                    ? fill(tr('Jarda incompatível com {zone}; ajuste a região ou a jarda.'), { zone: tr(FIELD_ZONE_LABELS[diagram.fieldZone ?? 'UNKNOWN']) })
                    : diagram.fieldPosition
                      ? fill(tr('{side} {yard}; ajuste manual disponível.'), { side: diagram.fieldPosition.side === 'ATTACK' ? tr('Ataque') : tr('Defesa'), yard: diagram.fieldPosition.yardline })
                      : diagram.fieldZone && diagram.fieldZone !== 'UNKNOWN'
                        ? fill(tr('{zone} selecionada; informe a jarda se quiser ajuste manual.'), { zone: tr(FIELD_ZONE_LABELS[diagram.fieldZone]) })
                        : tr('Sem jarda absoluta; os números exatos ficam ocultos.')}
                </span>
                <button type="button" aria-label={fieldExpanded ? tr('Reduzir campo') : tr('Ampliar campo')}
                  onClick={() => setFieldExpanded((expanded) => !expanded)}
                  className="min-h-10 rounded-lg border border-cyan-900 px-3 text-xs text-cyan-100">{fieldExpanded ? tr('Reduzir campo') : tr('⤢ Ampliar campo')}</button>
              </div>
            </div>
            <div className={fieldExpanded ? 'flex min-h-[65vh] flex-1 items-center justify-center' : ''}>
            <TacticalFieldSvg diagram={diagram} dispatch={dispatch} expanded={fieldExpanded} teamColor={teamColor} pendingPlacement={pendingPlacement}
              selectedPlayerId={selectedPlayerId} selectedRouteId={selectedRouteId} routeDraft={routeDraft}
              routeToolArmed={routeToolArmed}
              onPlacementDone={() => setPendingPlacement(null)} onSelectPlayer={handleSelectPlayer}
              onSelectRoute={handleSelectRoute}
              onDraftPoint={handleDraftPoint} />
            </div>
            <p className="px-1 pt-2 text-[10px] text-slate-500">
              {pendingPlacement ? tr('Clique no campo para posicionar o jogador selecionado.') : routeDraft
                ? tr('Clique nos pontos de quebra para desenhar o caminho. Conclua quando estiver pronto.')
                : routeToolArmed ? tr('Clique no jogador que inicia a rota.')
                : diagram.own.classificationEvidence.status === 'REVIEW_REQUIRED' || diagram.opponent.classificationEvidence.status === 'REVIEW_REQUIRED'
                  ? tr('Estrutura de referência aplicada; revise nomes e alinhamento com a comissão. Arraste qualquer jogador para ajustar.')
                  : tr('Arraste os jogadores no campo. Cyan: nossa equipe. Vermelho: adversário.')}
            </p>
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label={tr('Jogador que inicia a linha')} value={selectedPlayerId || ''} onChange={(event) => {
                  const playerId = event.target.value;
                  if (playerId) handleSelectPlayer(playerId);
                  else { setSelectedPlayerId(null); setSelectedRouteId(null); }
                }}
                  className="min-h-10 min-w-52 rounded border border-slate-700 bg-slate-950 px-2 text-xs">
                  <option value="">{tr('Selecione jogador inicial…')}</option>
                  {diagram.own.players.map((player) => <option key={player.playerId} value={player.playerId}>{fill(tr('{name} · nossa equipe'), { name: player.label || tr('Sem nome') })}</option>)}
                  {diagram.opponent.players.map((player) => <option key={player.playerId} value={player.playerId}>{fill(tr('{name} · adversário'), { name: player.label || tr('Sem nome') })}</option>)}
                </select>
                {routeSource && !routeToolArmed && !routeDraft && isEligibleRouteReceiver(routeSource.player, diagram.unit, routeSource.side) && (
                  <select aria-label={fill(tr('Rota predefinida para {name}'), { name: routeSource.player.label || routeSource.player.position || tr('jogador selecionado') })}
                    value="" disabled={routeSource.player.x === null || routeSource.player.y === null}
                    onChange={(event) => { const presetId = event.target.value; if (presetId) addPredefinedRoute(presetId); }}
                    className="min-h-10 min-w-56 rounded border border-cyan-900 bg-slate-950 px-2 text-xs text-cyan-100">
                    <option value="">{tr('Adicionar rota predefinida…')}</option>
                    {(['Árvore de rotas', 'Quebras duplas'] as const).map((group) => (
                      <optgroup key={group} label={tr(group)}>
                        {ROUTE_PRESETS.filter((preset) => preset.group === group).map((preset) => (
                          <option key={preset.id} value={preset.id}>{preset.name}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                )}
                {([
                  ['ROUTE', 'Rota'], ['MOTION', 'Movimento'], ['BLOCK', 'Bloqueio']
                ] as const).map(([style, label]) => (
                  <button key={style} type="button" aria-pressed={routeStyle === style} disabled={Boolean(routeDraft)} onClick={() => selectRouteStyle(style)}
                    className={`min-h-10 rounded-lg border px-3 text-xs ${routeStyle === style ? 'border-cyan-500 bg-cyan-950/60 text-cyan-100' : 'border-slate-700 text-slate-300'}`}>
                    {tr(label)}
                  </button>
                ))}
                <span className="ml-1 text-[10px] text-slate-500">{tr('Traço')}</span>
                {([['SOLID', 'Contínuo'], ['DASHED', 'Tracejado'], ['ZIGZAG', 'Zigue-zague']] as const).map(([pattern, label]) => (
                  <button key={pattern} type="button" aria-label={fill(tr('Traço {label}'), { label: tr(label) })} aria-pressed={linePattern === pattern}
                    onClick={() => selectLinePattern(pattern)} title={`${fill(tr('Traço {label}'), { label: tr(label) })}${pattern === 'DASHED' ? tr(' · Shift+clique') : pattern === 'ZIGZAG' ? tr(' · Alt+clique') : ''}`}
                    className={`min-h-9 rounded-lg border px-2 text-[10px] ${linePattern === pattern ? 'border-cyan-500 bg-cyan-950/60 text-cyan-100' : 'border-slate-700 text-slate-400'}`}>
                    {tr(label)}
                  </button>
                ))}
                <span className="ml-1 text-[10px] text-slate-500">{tr('Final')}</span>
                {([['ARROW', 'Seta'], ['BLOCK', 'Bloqueio'], ['NONE', 'Nenhum']] as const).map(([end, label]) => (
                  <button key={end} type="button" aria-label={fill(tr('Final {label}'), { label: tr(label) })} aria-pressed={lineEnd === end}
                    onClick={() => selectLineEnd(end)}
                    className={`min-h-9 rounded-lg border px-2 text-[10px] ${lineEnd === end ? 'border-cyan-500 bg-cyan-950/60 text-cyan-100' : 'border-slate-700 text-slate-400'}`}>
                    {tr(label)}
                  </button>
                ))}
                {routeDraft ? (
                  <>
                    <button type="button" disabled={routeDraft.points.length < 2} onClick={finishRouteDrawing}
                      className="min-h-10 rounded-lg border border-emerald-800 px-3 text-xs text-emerald-200 disabled:opacity-40">{tr('Concluir linha')}</button>
                    <button type="button" onClick={() => setRouteDraft(null)} className="min-h-10 rounded-lg border border-slate-700 px-3 text-xs text-slate-300">{tr('Cancelar')}</button>
                  </>
                ) : routeToolArmed ? (
                  <button type="button" onClick={() => setRouteToolArmed(false)}
                    className="min-h-10 rounded-lg border border-slate-700 px-3 text-xs text-slate-300">{tr('Cancelar')}</button>
                ) : (
                  <button type="button" onClick={() => { setRouteToolArmed(true); setSelectedRouteId(null); }}
                    className="min-h-10 rounded-lg border border-cyan-900 px-3 text-xs text-cyan-200">{tr('Adicionar rota')}</button>
                )}
                {selectedRouteId && !routeDraft && (
                  <>
                    <select aria-label={tr('Duplicar rota selecionada para jogador')} value="" onChange={(event) => {
                      if (event.target.value) duplicateSelectedRoute(event.target.value);
                    }} className="min-h-10 rounded-lg border border-cyan-900 bg-slate-950 px-3 text-xs text-cyan-100">
                      <option value="">{tr('Duplicar rota para jogador…')}</option>
                      {[...diagram.own.players, ...diagram.opponent.players]
                        .filter((player) => player.playerId !== selectedRoute?.playerId && player.x !== null && player.y !== null)
                        .map((player) => <option key={player.playerId} value={player.playerId}>{player.label || player.position || tr('Jogador')} · {diagram.opponent.players.some(({ playerId }) => playerId === player.playerId) ? tr('adversário') : tr('nossa equipe')}</option>)}
                    </select>
                    <button type="button" onClick={deleteSelectedRoute} className="min-h-10 rounded-lg border border-rose-900 px-3 text-xs text-rose-200">{tr('Excluir linha selecionada')}</button>
                  </>
                )}
                {routeCopyNotice && <p role="status" className="w-full text-[10px] text-amber-200">{routeCopyNotice}</p>}
              </div>
              {routeSource && (routeSource.player.x === null || routeSource.player.y === null) && (
                <p className="text-[10px] text-amber-200">{tr('Posicione este jogador no campo antes de começar a linha.')}</p>
              )}
            <p className="text-[10px] text-slate-500">{tr('Atalhos: Delete exclui a rota selecionada · Ctrl/Cmd+Z desfazer · Ctrl/Cmd+Y ou Ctrl/Cmd+Shift+Z refazer · Ctrl/Cmd+D desenhar · Ctrl/Cmd+S selecionar · Esc cancelar · Shift+clique tracejado · Alt+clique zigue-zague.')}</p>
            <p className="text-[10px] text-slate-500">{tr('Selecione X/H/Y/Z/RB e escolha uma rota pronta para desenhá-la na hora. Para qualquer outra trajetória, use Adicionar rota e marque os pontos no campo.')}</p>
            </div>
              {diagram.unit === 'OFFENSE' && offenseSide.formationName?.trim() && (
                <div className="grid gap-2 rounded-lg border border-cyan-950 bg-slate-950/70 p-3 sm:grid-cols-[minmax(240px,0.7fr)_1fr] sm:items-center">
                  <label className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-200">Passing Concepts
                    <select aria-label="Passing concepts" value="" onChange={(event) => applyPassingConcept(event.target.value)}
                      className="mt-1 min-h-10 w-full rounded border border-cyan-900 bg-slate-950 px-2 text-xs text-cyan-50">
                      <option value="">{tr('Selecionar conceito para gerar rotas…')}</option>
                      {PASSING_CONCEPTS.map((concept) => <option key={concept.id} value={concept.id}>{concept.name}</option>)}
                    </select>
                  </label>
                  <div className="text-[10px] text-slate-400">
                    {tr('Gera rotas para X, H, Y, Z e RB presentes e posicionados. As linhas ficam editáveis; ao reaplicar, confirma a substituição das rotas desses jogadores.')}
                    {conceptNotice && <p role="status" className="mt-1 text-cyan-200">{conceptNotice}</p>}
                  </div>
                </div>
              )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-[10px] text-slate-400">{fill(tr('{count} linhas no desenho'), { count: diagram.routes.length })}</span>
              <button type="button" onClick={() => dispatch({ type: 'SET_STATUS', status: 'DRAFT' })} className="flex min-h-10 items-center gap-1.5 rounded border border-slate-700 px-3 text-xs text-slate-300"><RotateCcw className="h-3.5 w-3.5" /> {tr('Marcar rascunho')}</button>
            </div>
          </div>
          <div className="space-y-3">
            {playerFields('own', tr('Nossa equipe'), 'text-cyan-200')}
            <div className="flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.2em] text-slate-500">VS.</div>
            {playerFields('opponent', tr('Formação adversária'), 'text-rose-200')}
          </div>
        </div>
      </div>
    </div>
  );
};
