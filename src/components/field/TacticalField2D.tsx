import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Shield,
  Users,
  Eye,
  EyeOff,
  Info,
  Layers,
  Sparkles,
  Maximize2,
  Minimize2,
  ChevronDown,
  Activity,
  Compass,
  ArrowRight,
  Edit3,
  Flame,
  AlertCircle,
  RotateCcw,
  Save,
  FolderOpen,
  Trash2,
  CheckCircle2,
  X,
  Move,
  Printer,
  Download,
  Copy,
  FileText,
  Link2,
  Unlink,
  Shirt,
  UserCheck,
  Hash,
  Target,
  Zap,
  Route,
  Lightbulb,
  Scale,
  ShieldCheck
} from 'lucide-react';
import type { DefensiveFront, CoverageCall, OffensivePersonnel, DefensivePersonnel, PlayerProfile } from '../../../server/types/football';
import { findProfileForCoachJersey } from './tacticalRosters';
import { censusSpots, geometryFromLabels, isBaseDefense, isOffenseUnread, offsetSideFromBackfield } from './filmTaggerFieldModel';
import type { OffenseCensus, OffenseFacing } from '../../../server/football/playerCensus';
import type { CoachFieldLayout } from '../../../server/football/coachFieldLayout';
import { CoachMarkedField2D } from './CoachMarkedField2D';
import { applyDefensiveAlignment, applyShellToSafeties, parseShell, threeTechSideRead } from './alignmentPlacement';
import { readGapOccupancy } from './gapOccupancy';
import type { DefensiveAlignment } from '../../../server/football/defensiveAlignment';
import { useOptionalAuth } from '../../auth/AuthContext';
import { fill } from '../../../shared/i18n';
import { useOptionalLocale } from '../../i18n/LocaleContext';

const identityTranslate = (source: string) => source;
import { useOptionalTeamContext } from '../../teams/TeamContext';
import {
  CUSTOM_DESIGNS_BASE,
  SAVED_COUNTERS_BASE,
  readScopedList,
  scopedStorageKey,
  writeScopedList
} from '../playbook/customPlayStore';

export interface TacticalField2DProps {
  /** Primary play type ('RUN' | 'PASS' | 'RPO' | 'SCREEN') */
  playType?: string;
  /** Primary run family ('INSIDE ZONE' | 'OUTSIDE / WIDE ZONE' | 'POWER' | 'COUNTER' | 'DRAW') */
  runFamily?: string;
  /** Primary pass concept ('MESH' | 'DAGGER' | 'SMASH' | 'FLOOD / SAIL' | 'Y-CROSS' | 'STICK' | 'VERTICALS') */
  passConcept?: string;
  /** Pressure type ('4-MAN' | '5-MAN' | 'CREEPER' | 'SIMULATED PRESSURE') */
  pressureType?: string;
  /** Whether temporal tracking phase controls are enabled (defaults to true) */
  temporalTrackingEnabled?: boolean;
  /** Primary defensive front detected in dossier or snap (e.g. OVER, UNDER, TITE) */
  baseFront?: DefensiveFront | string;
  /** Primary coverage family detected in dossier or snap (e.g. COVER 3 SKY, COVER 2) */
  baseCoverage?: CoverageCall | string;
  /** Primary offensive personnel (defaults to 11P) */
  baseOffensivePersonnel?: OffensivePersonnel | string;
  /** Primary defensive personnel (defaults to 4-2-5 NICKEL) */
  baseDefensivePersonnel?: DefensivePersonnel | string;
  /** Specific formation string from snap (e.g. TRIPS RIGHT, TRIPS LEFT, DOUBLES 2X2, EMPTY, BUNCH) */
  formation?: string;
  /** Formation family (e.g. TRIPS, DOUBLES, EMPTY, BUNCH, STACK, HEAVY) */
  formationFamily?: string;
  /** Backfield alignment (e.g. SHOTGUN, PISTOL, UNDER CENTER, OFFSET_LEFT, OFFSET_RIGHT) */
  backfield?: string;
  /** Strength side of the formation ('LEFT' | 'RIGHT' | 'FIELD' | 'BOUNDARY' | 'UNKNOWN') */
  strength?: string;
  /** Box count detected by AI */
  boxCount?: number | null;
  /** Pre-snap motion detected by AI */
  motion?: string;
  /** Optional snap ID for display and auto-synchronization */
  snapId?: string;
  /** Custom title for the card header */
  title?: string;
  /** Custom subtitle for the card header */
  subtitle?: string;
  /** Optional custom container CSS classes */
  className?: string;
  /** Optional compact mode flag */
  compact?: boolean;
  /** Ativação inicial do Gerador de Contra-Ataques pelo Copilot (Opção 3) */
  initialAutoCounter?: boolean;
  /** Modo de exibição das camisas no campinho: 'POSITION' | 'JERSEY' | 'NAME' (Opção 2) */
  playerLabelMode?: 'POSITION' | 'JERSEY' | 'NAME';
  /** Nome do time do ataque, só para exibição e para casar a camisa digitada pelo coach com o perfil real do time */
  offenseTeam?: string;
  /** Time da defesa para resolução de roster */
  defenseTeam?: string;
  /** Lista opcional de perfis de jogadores injetada externamente */
  customRoster?: PlayerProfile[];
  /** Callback quando o coach inspeciona ou clica no perfil completo de um jogador */
  onSelectPlayerProfile?: (profile: PlayerProfile) => void;
  /** Sincronização do Vídeo com o Campinho (Opção 1) */
  videoCurrentTime?: number | null;
  videoIsPlaying?: boolean;
  snapMomentSeconds?: number;
  clipDuration?: number;
  onSeekVideo?: (seconds: number) => void;
  /** Whether the interactive Play Designer prancheta is enabled (default: true) */
  enableDesignerMode?: boolean;
  /** Callback fired when a coach saves a play design */
  onSaveDesign?: (design: SavedPlayDesign) => void;
  /** Se a Matriz de Gaps e Box Advantage deve iniciar aberta (default: false) */
  showGapMatrixDefault?: boolean;
  /** True quando não há snaps validados: o desenho é só um exemplo e nunca é rotulado como dado de vídeo/IA */
  illustrative?: boolean;
  /** Film Tagger reading of nickel side, DL techniques and LB spots (AI hypothesis); already checked as current. */
  defensiveAlignment?: DefensiveAlignment | null;
  /** Receiver count at the snap (e.g. "2X2") derived from the player list; used only when no formation name was read. */
  atSnapDistribution?: string;
  /** Pre-snap shell the Tagger read ("1-HIGH", "2-HIGH", "0-HIGH"); sets how many safeties are deep when no coverage was read. */
  shellPre?: string;
  /** Players the Tagger listed (AI hypothesis); drawn on their own when no formation was read, instead of a generic model. */
  offenseCensus?: OffenseCensus | null;
  /** Direction the coach said the offense moves on screen, used to turn screen sides into offense left/right. */
  coachFacing?: OffenseFacing | null;
  /** Players the coach marked on the video frame (already checked as current for this snap): drawn instead of the label template. */
  coachLayout?: CoachFieldLayout | null;
}

export interface GapTelemetry {
  id: 'D_L' | 'C_L' | 'B_L' | 'A_L' | 'A_R' | 'B_R' | 'C_R' | 'D_R';
  label: string;
  name: string;
  x: number;
  assignedDefender?: {
    id: string;
    position: string;
    label: string;
    technique: string;
    x: number;
    y: number;
  };
  assignedBlockers: string[];
  advantageScore: number; // +1, 0, -1
  status: 'OFFENSE_ADVANTAGE' | 'NEUTRAL_BALANCED' | 'DEFENSE_OVERLOAD';
  color: string;
  recommendedRun: string;
  coachingKey: string;
}

export interface BoxAdvantageAnalysis {
  offenseBlockers: number;
  defenseDefenders: number;
  boxRatio: number;
  status: 'LIGHT_BOX' | 'NEUTRAL_BOX' | 'LOADED_BOX';
  statusBadge: string;
  bestAlley: GapTelemetry;
  worstAlley: GapTelemetry;
  gaps: GapTelemetry[];
  overallAdvice: string;
}

export interface SavedPlayDesign {
  id: string;
  name: string;
  createdAt: string;
  formation: string;
  playType: string;
  runFamily?: string;
  passConcept?: string;
  coverage: string;
  front: string;
  positions: Record<string, { x: number; y: number }>;
  routes: Record<string, { x: number; y: number }>;
  /** Routes the coach drew point by point in the Play Designer, by player id (the start is the player's marker). */
  drawnRoutes?: Record<string, { x: number; y: number }[]>;
  notes?: string;
  snapId?: string;
}

export type TemporalPhase = 'PRE_SNAP' | 'AT_SNAP' | 'POST_SNAP';

export interface PlayerTrajectory {
  id: string;
  type: 'PASS_ROUTE' | 'RUN_PATH' | 'PASS_RUSH' | 'COVERAGE_DROP' | 'PRE_SNAP_MOTION';
  label: string;
  pathD: string;
  target: { x: number; y: number };
  color: string;
  markerId: string;
  strokeDash?: string;
}

export interface TacticalPlayer {
  id: string;
  side: 'OFFENSE' | 'DEFENSE';
  position: string;
  label: string;
  x: number;
  y: number;
  unit: 'OL' | 'SKILL' | 'QB' | 'DL' | 'LB' | 'DB';
  role: string;
  alignment: string;
  responsibility: string;
  inMotion?: boolean;
  jerseyNo?: number;
  playerName?: string;
  playerKey?: string;
  profile?: PlayerProfile;
}

export type FormationPreset =
  | 'AUTO_AI'
  | 'TRIPS_RIGHT'
  | 'TRIPS_LEFT'
  | 'TREY_RIGHT'
  | 'DOUBLES_2X2'
  | 'ACE_12P'
  | 'EMPTY_3X2'
  | 'BUNCH_RIGHT'
  | 'BUNCH_LEFT'
  | 'STACK_RIGHT'
  | 'I_FORM_PRO'
  | 'HEAVY_ACE';

/** Button look shared by the field toolbar: 40 px tall, 12 px text, state shown by color and, for layers, by a dot. */
const FIELD_CHIP = 'flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-10';
const FIELD_CHIP_ON = {
  cyan: 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100',
  purple: 'border-purple-400/50 bg-purple-500/15 text-purple-100',
  rose: 'border-rose-400/50 bg-rose-500/15 text-rose-100',
  emerald: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100',
  amber: 'border-amber-400/60 bg-amber-500/15 text-amber-100'
} as const;
const fieldChipTone = (on: boolean, tone: keyof typeof FIELD_CHIP_ON) =>
  on ? FIELD_CHIP_ON[tone] : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10';

export const TacticalField2D: React.FC<TacticalField2DProps> = ({
  baseFront = 'OVER',
  baseCoverage = 'COVER 3 SKY',
  baseOffensivePersonnel = '11P',
  baseDefensivePersonnel = '4-2-5 NICKEL',
  formation,
  formationFamily,
  backfield,
  strength,
  boxCount: aiBoxCount,
  motion,
  snapId,
  title,
  subtitle,
  className = '',
  compact = false,
  playType,
  runFamily,
  passConcept,
  pressureType,
  temporalTrackingEnabled = true,
  enableDesignerMode = true,
  onSaveDesign,
  initialAutoCounter = false,
  playerLabelMode = 'JERSEY',
  offenseTeam,
  defenseTeam,
  customRoster,
  onSelectPlayerProfile,
  videoCurrentTime,
  videoIsPlaying,
  snapMomentSeconds,
  clipDuration,
  onSeekVideo,
  showGapMatrixDefault = false,
  illustrative = false,
  defensiveAlignment = null,
  atSnapDistribution,
  shellPre,
  offenseCensus = null,
  coachFacing = null,
  coachLayout = null
}) => {
  // With a current marking from the coach the field shows it; the label template stays one click away.
  const [fieldView, setFieldView] = useState<'MARKED' | 'MODEL'>('MARKED');
  // Manual preset selector (starts at AUTO_AI so it directly reflects what the AI and video identify)
  const [selectedPreset, setSelectedPreset] = useState<FormationPreset>('AUTO_AI');
  const [selectedPlayer, setSelectedPlayer] = useState<TacticalPlayer | null>(null);
  const [conflictReadOpen, setConflictReadOpen] = useState<boolean>(false);
  // Opção 4: Matriz de Gaps e Vantagem de Bloqueio (Run-Fit & Box Advantage Matrix)
  const [showGapMatrix, setShowGapMatrix] = useState<boolean>(showGapMatrixDefault);
  const [selectedGapId, setSelectedGapId] = useState<string | null>(null);
  const [overrideRunConcept, setOverrideRunConcept] = useState<string | null>(null);
  const [showCoverageZones, setShowCoverageZones] = useState<boolean>(true);
  const [showConflictHeatmap, setShowConflictHeatmap] = useState<boolean>(true);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  // -------------------------------------------------------------
  // OPÇÃO 4: EXPORTAÇÃO DE PRANCHAS TÁTICAS (SCOUT PLAYCARDS PDF / PNG)
  // -------------------------------------------------------------
  const [playcardModalOpen, setPlaycardModalOpen] = useState<boolean>(false);
  const [playcardTitle, setPlaycardTitle] = useState<string>('');
  const [playcardOpponent, setPlaycardOpponent] = useState<string>('');
  const [playcardNotes, setPlaycardNotes] = useState<string>('');
  const [isExportingPng, setIsExportingPng] = useState<boolean>(false);

  const handleOpenPlaycardModal = () => {
    const defaultTitle = `${selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || '11P Trips')} • ${effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept}`;
    setPlaycardTitle(defaultTitle);
    setPlaycardModalOpen(true);
  };

  const handleExportPng = () => {
    if (!svgRef.current) return;
    setIsExportingPng(true);
    try {
      const svgEl = svgRef.current;
      const serializer = new XMLSerializer();
      let svgString = serializer.serializeToString(svgEl);

      if (!svgString.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
        svgString = svgString.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
      }

      const canvas = document.createElement('canvas');
      const width = 1600;
      const height = 900;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setIsExportingPng(false);
        return;
      }

      // Fundo Escuro Cibernético
      ctx.fillStyle = '#020617';
      ctx.fillRect(0, 0, width, height);

      // Header Banner
      ctx.fillStyle = '#0b1329';
      ctx.fillRect(0, 0, width, 110);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, width, 110);

      // Header Text
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 24px monospace';
      ctx.fillText('VQC FOOTBALL INTELLIGENCE — ADVANCE SCOUT PLAYCARD', 40, 46);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px sans-serif';
      const cardHeaderTitle = playcardTitle || `${selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || tr('Formação'))} • ${effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept}`;
      ctx.fillText(cardHeaderTitle, 40, 84);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px monospace';
      const oppText = playcardOpponent ? fill(tr('OPONENTE: {name}'), { name: playcardOpponent.toUpperCase() }) : 'GAME PLAN SCOUT CARD';
      ctx.fillText(oppText, width - 360, 46);

      const situationText = fill(tr('COBERTURA: {coverage}  •  FRONT: {front}  •  BOX: {count}H'), { coverage: activeCoverage, front: activeFront, count: displayBoxCount });
      ctx.fillText(situationText, width - 480, 84);

      // Imagem do Diagrama SVG
      const img = new Image();
      const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);

      img.onload = () => {
        // Diagrama no lado esquerdo
        const fieldX = 40;
        const fieldY = 130;
        const fieldW = 1040;
        const fieldH = 730;
        ctx.drawImage(img, fieldX, fieldY, fieldW, fieldH);
        URL.revokeObjectURL(url);

        // Borda do Diagrama
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.strokeRect(fieldX, fieldY, fieldW, fieldH);

        // Painel Lateral de Dossiê Tático
        const dossierX = 1110;
        const dossierY = 130;
        const dossierW = 450;
        const dossierH = 730;

        ctx.fillStyle = '#090d16';
        ctx.fillRect(dossierX, dossierY, dossierW, dossierH);
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(dossierX, dossierY, dossierW, dossierH);

        // Título do Dossiê
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 18px monospace';
        ctx.fillText('TACTICAL SCOUT DOSSIER', dossierX + 25, dossierY + 40);

        // Seção 1: Esquema Ofensivo
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 15px sans-serif';
        ctx.fillText(tr('1. ESQUEMA OFENSIVO'), dossierX + 25, dossierY + 80);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '14px sans-serif';
        ctx.fillText(fill(tr('• Conceito: {concept}'), { concept: effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept }), dossierX + 35, dossierY + 110);
        ctx.fillText(fill(tr('• Formação: {formation}'), { formation: selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || 'Auto AI') }), dossierX + 35, dossierY + 135);
        ctx.fillText(fill(tr('• Pessoal: {offense} ({defense})'), { offense: baseOffensivePersonnel || '11P', defense: baseDefensivePersonnel || '4-2-5 Nickel' }), dossierX + 35, dossierY + 160);

        // Seção 2: Apresentação Defensiva
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 15px sans-serif';
        ctx.fillText(tr('2. APRESENTAÇÃO DEFENSIVA'), dossierX + 25, dossierY + 205);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '14px sans-serif';
        ctx.fillText(fill(tr('• Cobertura: {coverage}'), { coverage: activeCoverage }), dossierX + 35, dossierY + 235);
        ctx.fillText(fill(tr('• Front & Box: {front} ({count} no box)'), { front: activeFront, count: displayBoxCount }), dossierX + 35, dossierY + 260);
        const dossierThreeTech = threeTechSideRead(players);
        if (dossierThreeTech) ctx.fillText(fill(tr('• 3-Technique: {strength} B-Gap'), { strength: dossierThreeTech }), dossierX + 35, dossierY + 285);

        // Seção 3: Defensor em Conflito
        ctx.fillStyle = '#f87171';
        ctx.font = 'bold 15px sans-serif';
        ctx.fillText(tr('3. DEFENSOR EM CONFLITO'), dossierX + 25, dossierY + 330);
        ctx.fillStyle = '#fca5a5';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText(fill(tr('Alvo: {name}'), { name: conflictAnalysis.defenderLabel }), dossierX + 35, dossierY + 360);

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '13px sans-serif';
        const words = conflictAnalysis.coachingRead.split(' ');
        let line = '';
        let curY = dossierY + 388;
        for (const w of words) {
          const testLine = line + w + ' ';
          if (ctx.measureText(testLine).width > 380) {
            ctx.fillText(line, dossierX + 35, curY);
            line = w + ' ';
            curY += 20;
          } else {
            line = testLine;
          }
        }
        ctx.fillText(line, dossierX + 35, curY);

        // Seção 4: Chaves de Execução do Coach
        const notesY = Math.max(curY + 35, dossierY + 490);
        ctx.fillStyle = '#34d399';
        ctx.font = 'bold 15px sans-serif';
        ctx.fillText(tr('4. CHAVES DE EXECUÇÃO DO COACH'), dossierX + 25, notesY);

        const notesText = playcardNotes || tr('Atacar o espaço vago do apex defender se ele der o primeiro passo na contenção de corrida. Preservar disciplina de profundidade da rota.');
        const noteWords = notesText.split(' ');
        let nLine = '';
        let nCurY = notesY + 28;
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'italic 13px sans-serif';
        for (const nw of noteWords) {
          const testNLine = nLine + nw + ' ';
          if (ctx.measureText(testNLine).width > 380) {
            ctx.fillText(nLine, dossierX + 35, nCurY);
            nLine = nw + ' ';
            nCurY += 20;
          } else {
            nLine = testNLine;
          }
        }
        ctx.fillText(nLine, dossierX + 35, nCurY);

        // Footer
        ctx.fillStyle = '#64748b';
        ctx.font = '12px monospace';
        ctx.fillText(`VQC Football Intelligence • ${new Date().toLocaleDateString('pt-BR')}`, dossierX + 25, dossierH + 110);

        // Download PNG
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        const sanitized = (cardHeaderTitle || 'playcard').replace(/[^a-zA-Z0-9_-]/g, '_');
        a.download = `VQC_Playcard_${sanitized}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setIsExportingPng(false);
        setToastMessage(tr('✅ Playcard PNG exportado em alta resolução (1600x900)!'));
      };

      img.onerror = () => {
        setIsExportingPng(false);
        setToastMessage(tr('Falha ao renderizar SVG para imagem'));
      };
      img.src = url;
    } catch (err) {
      console.error('Export PNG failed:', err);
      setIsExportingPng(false);
    }
  };

  const handlePrintPdf = () => {
    window.print();
    setToastMessage(tr('Janela de impressão / Salvar como PDF ativada'));
  };

  const handleCopyTacticalSummary = () => {
    const summary = `=== VQC SCOUT PLAYCARD ===
${fill(tr('JOGADA: {title}'), { title: playcardTitle || `${selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || tr('Formação'))} - ${effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept}` })}
${fill(tr('OPONENTE: {name}'), { name: playcardOpponent || tr('Geral') })}
${fill(tr('SITUAÇÃO: Cobertura {coverage} | Front {front} | Box: {count} homens'), { coverage: activeCoverage, front: activeFront, count: displayBoxCount })}
${fill(tr('ESQUEMA: {type} ({concept})'), { type: effectivePlayType, concept: effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept })}
${fill(tr('DEFENSOR EM CONFLITO: {name}'), { name: conflictAnalysis.defenderLabel })}
${fill(tr('LEITURA TÁTICA: {read}'), { read: conflictAnalysis.coachingRead })}
${fill(tr('NOTAS DO COACH: {notes}'), { notes: playcardNotes || tr('Preservar disciplina de profundidade da rota e atacar o vazio tático.') })}
==========================`;
    try {
      navigator.clipboard.writeText(summary);
      setToastMessage(tr('📋 Resumo tático copiado para a área de transferência!'));
    } catch {
      setToastMessage(tr('Não foi possível copiar automaticamente'));
    }
  };

  // -------------------------------------------------------------
  // OPÇÃO 2: MODO PLAY DESIGNER (PRANCHETA INTERATIVA COM DRAG & DROP)
  // -------------------------------------------------------------
  const [isDesignerMode, setIsDesignerMode] = useState<boolean>(false);
  const [customPositions, setCustomPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [customRoutes, setCustomRoutes] = useState<Record<string, { x: number; y: number }>>({});
  // Routes drawn point by point: "routeDrawMode" waits for a player, "routeDrawFor" collects that player's points.
  const [drawnRoutes, setDrawnRoutes] = useState<Record<string, { x: number; y: number }[]>>({});
  const [routeDrawMode, setRouteDrawMode] = useState<boolean>(false);
  const [routeDrawFor, setRouteDrawFor] = useState<string | null>(null);
  const [draggedEntity, setDraggedEntity] = useState<{
    type: 'PLAYER' | 'ROUTE';
    id: string;
  } | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);
  const [savedDrawerOpen, setSavedDrawerOpen] = useState<boolean>(false);
  const [newPlayName, setNewPlayName] = useState<string>('');
  const [newPlayNotes, setNewPlayNotes] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [savedDesigns, setSavedDesigns] = useState<SavedPlayDesign[]>([]);

  const svgRef = useRef<SVGSVGElement | null>(null);

  // Prancheta local: escopo por usuário + equipe (a chave legada compartilhada só é lida na importação).
  // Opcionais: o componente também renderiza em harness/preview sem provedores; nesse caso nada é persistido.
  const tr = useOptionalLocale()?.t ?? identityTranslate;
  const user = useOptionalAuth()?.user ?? null;
  const activeTeam = useOptionalTeamContext()?.activeTeam ?? null;
  const designsKey = scopedStorageKey(CUSTOM_DESIGNS_BASE, user?.uid, activeTeam?.teamId);
  const countersKey = scopedStorageKey(SAVED_COUNTERS_BASE, user?.uid, activeTeam?.teamId);

  useEffect(() => {
    setSavedDesigns(readScopedList<SavedPlayDesign>(localStorage, designsKey));
  }, [designsKey]);

  // Timer para mensagens toast
  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 3500);
    return () => clearTimeout(t);
  }, [toastMessage]);

  // Conversão de coordenadas da tela para o viewBox do SVG (720x380)
  const getSvgCoordinates = (clientX: number, clientY: number) => {
    if (!svgRef.current) return null;
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const screenCTM = svg.getScreenCTM();
    if (!screenCTM) return null;
    const transformed = pt.matrixTransform(screenCTM.inverse());
    return {
      x: Math.max(35, Math.min(685, Math.round(transformed.x))),
      y: Math.max(30, Math.min(350, Math.round(transformed.y)))
    };
  };

  const finishDrawnRoute = () => {
    setRouteDrawFor((id) => {
      if (id) setDrawnRoutes((prev) => (prev[id]?.length ? prev : Object.fromEntries(Object.entries(prev).filter(([k]) => k !== id))));
      return null;
    });
  };

  // A click on the empty field adds the next point of the route being drawn (a click on a player is ignored: it only picks the player).
  const handleFieldClick = (e: React.MouseEvent) => {
    if (!isDesignerMode || !routeDrawFor) return;
    const coords = getSvgCoordinates(e.clientX, e.clientY);
    if (!coords) return;
    const owner = players.find((q) => q.id === routeDrawFor);
    const pts = drawnRoutes[routeDrawFor] ?? [];
    const last = pts.length > 0 ? pts[pts.length - 1] : owner ? getPlayerRenderPos(owner) : null;
    if (last && Math.hypot(coords.x - last.x, coords.y - last.y) < 8) return; // the click that picked the player, or a double click
    setDrawnRoutes((prev) => ({ ...prev, [routeDrawFor]: [...(prev[routeDrawFor] ?? []), coords] }));
  };

  useEffect(() => {
    if (!isDesignerMode || !routeDrawMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') { e.preventDefault(); finishDrawnRoute(); }
      else if (e.key === 'Escape') { e.preventDefault(); if (routeDrawFor) { setDrawnRoutes((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== routeDrawFor))); setRouteDrawFor(null); } else setRouteDrawMode(false); }
      else if (e.key === 'Backspace' && routeDrawFor) { e.preventDefault(); setDrawnRoutes((prev) => ({ ...prev, [routeDrawFor]: (prev[routeDrawFor] ?? []).slice(0, -1) })); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDesignerMode, routeDrawMode, routeDrawFor]);

  const handlePointerDownPlayer = (e: React.PointerEvent, p: TacticalPlayer) => {
    if (!isDesignerMode) return;
    e.stopPropagation();
    if (routeDrawMode) {
      // Picking the player starts his route; once drawing, a press on any marker is just another point (the click reaches the field).
      if (!routeDrawFor) {
        setRouteDrawFor(p.id);
        setDrawnRoutes((prev) => ({ ...prev, [p.id]: [] }));
      }
      return;
    }
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {}
    setDraggedEntity({ type: 'PLAYER', id: p.id });
    setSelectedPlayer(p);
  };

  const handlePointerDownRoute = (e: React.PointerEvent, routeId: string) => {
    if (!isDesignerMode) return;
    e.stopPropagation();
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {}
    setDraggedEntity({ type: 'ROUTE', id: routeId });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggedEntity) return;
    const coords = getSvgCoordinates(e.clientX, e.clientY);
    if (!coords) return;

    if (draggedEntity.type === 'PLAYER') {
      setCustomPositions(prev => ({
        ...prev,
        [draggedEntity.id]: coords
      }));
    } else if (draggedEntity.type === 'ROUTE') {
      setCustomRoutes(prev => ({
        ...prev,
        [draggedEntity.id]: coords
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (draggedEntity) {
      try {
        (e.currentTarget as Element).releasePointerCapture(e.pointerId);
      } catch {}
      setDraggedEntity(null);
    }
  };

  const handleResetAlignment = () => {
    setCustomPositions({});
    setCustomRoutes({});
    setDrawnRoutes({});
    setRouteDrawMode(false);
    setRouteDrawFor(null);
    setToastMessage(tr('Alinhamento resetado para os padrões da IA'));
  };

  const handleSavePlayDesign = () => {
    const playName = newPlayName.trim() || `Jogada Custom - ${effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept}`;
    const newDesign: SavedPlayDesign = {
      id: `play-${Date.now()}`,
      name: playName,
      createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      formation: selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || 'Auto AI'),
      playType: effectivePlayType,
      runFamily: effectivePlayType === 'RUN' ? effectiveRunFamily : undefined,
      passConcept: effectivePlayType === 'PASS' ? effectivePassConcept : undefined,
      coverage: activeCoverage,
      front: activeFront,
      positions: customPositions,
      routes: customRoutes,
      drawnRoutes: Object.keys(drawnRoutes).length ? drawnRoutes : undefined,
      notes: newPlayNotes.trim() || undefined,
      snapId: snapId
    };

    const updated = [newDesign, ...savedDesigns];
    setSavedDesigns(updated);
    const persisted = writeScopedList(localStorage, designsKey, updated);
    if (persisted) window.dispatchEvent(new CustomEvent('vqc:play-design-saved', { detail: newDesign }));
    onSaveDesign?.(newDesign);
    setSaveModalOpen(false);
    setNewPlayName('');
    setNewPlayNotes('');
    setToastMessage(persisted
      ? fill(tr('✅ Jogada "{name}" salva no Game Plan!'), { name: playName })
      : fill(tr('Jogada "{name}" não foi salva: entre com uma conta e selecione uma equipe.'), { name: playName }));
  };

  const handleLoadDesign = (design: SavedPlayDesign) => {
    setCustomPositions(design.positions || {});
    setCustomRoutes(design.routes || {});
    setIsDesignerMode(true);
    setSavedDrawerOpen(false);
    setToastMessage(fill(tr('Prancheta "{name}" carregada no campo'), { name: design.name }));
  };

  const handleDeleteDesign = (id: string) => {
    const updated = savedDesigns.filter(d => d.id !== id);
    setSavedDesigns(updated);
    writeScopedList(localStorage, designsKey, updated);
    window.dispatchEvent(new CustomEvent('vqc:play-design-saved'));
    setToastMessage(tr('Jogada removida da prancheta'));
  };

  // -------------------------------------------------------------
  // FASE 2: TRACKING TEMPORAL & LINHA DO TEMPO DA JOGADA
  // -------------------------------------------------------------
  const [temporalPhase, setTemporalPhase] = useState<TemporalPhase>('PRE_SNAP');
  const [isPlayingTimeline, setIsPlayingTimeline] = useState<boolean>(false);
  const [showTrajectories, setShowTrajectories] = useState<boolean>(true);

  // -------------------------------------------------------------
  // OPÇÃO 3: GERADOR AUTOMÁTICO DE CONTRA-ATAQUES PELO COPILOT
  // -------------------------------------------------------------
  const [autoCounterActive, setAutoCounterActive] = useState<boolean>(initialAutoCounter ?? false);

  // -------------------------------------------------------------
  // OPÇÃO 2: RECONHECIMENTO DE CAMISAS & ROSTERS REAIS
  // -------------------------------------------------------------
  const [labelMode, setLabelMode] = useState<'POSITION' | 'JERSEY' | 'NAME'>(playerLabelMode ?? 'JERSEY');
  const [profileDrawerOpen, setProfileDrawerOpen] = useState<boolean>(false);
  const [activeScoutProfile, setActiveScoutProfile] = useState<PlayerProfile | null>(null);
  const [customJerseys, setCustomJerseys] = useState<Record<string, { jerseyNo: number; playerName: string }>>({});
  const [editJerseyModalOpen, setEditJerseyModalOpen] = useState<boolean>(false);
  const [editingPlayer, setEditingPlayer] = useState<TacticalPlayer | null>(null);
  const [editJerseyInput, setEditJerseyInput] = useState<string>('');
  const [editNameInput, setEditNameInput] = useState<string>('');

  const handleSaveCustomJersey = () => {
    if (!editingPlayer) return;
    const jNum = parseInt(editJerseyInput, 10);
    setCustomJerseys(prev => ({
      ...prev,
      [editingPlayer.id]: {
        jerseyNo: isNaN(jNum) ? (editingPlayer.jerseyNo || 0) : jNum,
        playerName: editNameInput.trim() || editingPlayer.playerName || ''
      }
    }));
    setEditJerseyModalOpen(false);
    setToastMessage(fill(tr('Camisa do atleta {position} atualizada para #{number}'), { position: editingPlayer.position, number: jNum || '?' }));
  };

  const getPlayerDisplayText = (p: TacticalPlayer) => {
    if (labelMode === 'JERSEY') {
      return p.jerseyNo != null ? `#${p.jerseyNo}` : p.label;
    }
    if (labelMode === 'NAME') {
      if (p.playerName) {
        const parts = p.playerName.trim().split(' ');
        return parts[parts.length - 1];
      }
      return p.label;
    }
    return p.label;
  };

  // -------------------------------------------------------------
  // OPÇÃO 1: SINCRONIZAÇÃO DE VÍDEO COM O CAMPINHO EM TEMPO REAL
  // -------------------------------------------------------------
  const [videoSyncEnabled, setVideoSyncEnabled] = useState<boolean>(true);
  const snapMoment = snapMomentSeconds ?? 3.0;

  // Cálculo da fase temporal e interpolação dinâmica com o vídeo
  const syncState = useMemo(() => {
    if (!videoSyncEnabled || videoCurrentTime == null) {
      return {
        isActive: false,
        phase: temporalPhase,
        dt: 0,
        routeProgress: temporalPhase === 'POST_SNAP' ? 1.0 : 0.0,
        motionProgress: temporalPhase === 'PRE_SNAP' ? 0.0 : 1.0
      };
    }

    const dt = videoCurrentTime - snapMoment;
    let phase: TemporalPhase = 'AT_SNAP';
    if (dt < -0.2) {
      phase = 'PRE_SNAP';
    } else if (dt > 0.2) {
      phase = 'POST_SNAP';
    } else {
      phase = 'AT_SNAP';
    }

    // Pré-snap motion: dura tipicamente 2.0s antes do snap (dt de -2.0 a 0.0)
    const motionProgress = Math.max(0, Math.min(1.0, (dt + 2.0) / 2.0));

    // Pós-snap: rotas e corridas se desenvolvem nos 2.5s após o snap (dt de 0.0 a 2.5)
    const routeProgress = Math.max(0, Math.min(1.0, dt / 2.5));

    return {
      isActive: true,
      phase,
      dt,
      routeProgress,
      motionProgress
    };
  }, [videoSyncEnabled, videoCurrentTime, snapMoment, temporalPhase]);

  const effectiveTemporalPhase = syncState.isActive ? syncState.phase : temporalPhase;

  // Reset de fase temporal ao trocar de snap
  useEffect(() => {
    setSelectedPreset('AUTO_AI');
    setSelectedPlayer(null);
    setTemporalPhase('PRE_SNAP');
    setIsPlayingTimeline(false);
  }, [snapId, formation, baseFront, baseCoverage, playType, passConcept, runFamily]);

  // Loop de animação contínua da jogada (Pré-snap -> No Snap -> Pós-Snap)
  useEffect(() => {
    if (!isPlayingTimeline) return;
    const phases: TemporalPhase[] = ['PRE_SNAP', 'AT_SNAP', 'POST_SNAP'];
    const interval = setInterval(() => {
      setTemporalPhase(prev => {
        const nextIdx = (phases.indexOf(prev) + 1) % phases.length;
        return phases[nextIdx];
      });
    }, 1800);
    return () => clearInterval(interval);
  }, [isPlayingTimeline]);

  // Reset to AUTO_AI and clear selected player whenever a new snap is chosen
  useEffect(() => {
    setSelectedPreset('AUTO_AI');
    setSelectedPlayer(null);
  }, [snapId, formation, baseFront, baseCoverage]);

  // -------------------------------------------------------------
  // MOTOR DE INFERÊNCIA GEOMÉTRICA (INTERPRETAÇÃO DO VÍDEO & IA)
  // -------------------------------------------------------------
  const effectiveStrength = useMemo<'LEFT' | 'RIGHT'>(() => {
    if (selectedPreset === 'TRIPS_LEFT' || selectedPreset === 'BUNCH_LEFT') return 'LEFT';
    if (selectedPreset === 'TRIPS_RIGHT' || selectedPreset === 'TREY_RIGHT' || selectedPreset === 'BUNCH_RIGHT' || selectedPreset === 'STACK_RIGHT') return 'RIGHT';

    const s = String(strength || '').toUpperCase();
    const f = String(formation || '').toUpperCase();
    if (s === 'LEFT' || f.includes('LEFT') || f.includes('TRIPS L') || f.includes('BUNCH L')) return 'LEFT';
    if (s === 'RIGHT' || f.includes('RIGHT') || f.includes('TRIPS R') || f.includes('BUNCH R')) return 'RIGHT';
    return 'RIGHT'; // Padrão de força se não especificado
  }, [selectedPreset, strength, formation]);

    const effectiveGeometry = useMemo<'TRIPS' | 'TREY' | 'TRIO' | 'DOUBLES' | 'ACE' | 'SLOT' | 'EMPTY' | 'BUNCH' | 'STACK' | 'HEAVY'>(() => {
    if (selectedPreset === 'TRIPS_RIGHT' || selectedPreset === 'TRIPS_LEFT') return 'TRIPS';
    if (selectedPreset === 'TREY_RIGHT') return 'TREY';
    if (selectedPreset === 'DOUBLES_2X2') return 'DOUBLES';
    if (selectedPreset === 'ACE_12P') return 'ACE';
    if (selectedPreset === 'EMPTY_3X2') return 'EMPTY';
    if (selectedPreset === 'BUNCH_RIGHT' || selectedPreset === 'BUNCH_LEFT') return 'BUNCH';
    if (selectedPreset === 'STACK_RIGHT') return 'STACK';
    if (selectedPreset === 'I_FORM_PRO' || selectedPreset === 'HEAVY_ACE') return 'HEAVY';

    // AUTO_AI: o nome da formação lida pelo Film Tagger manda; o pessoal só entra quando não há nome (ver filmTaggerFieldModel).
    return geometryFromLabels({ formation, formationFamily, personnel: baseOffensivePersonnel, distribution: atSnapDistribution });
  }, [selectedPreset, formation, formationFamily, baseOffensivePersonnel, atSnapDistribution]);

    const effectiveBackfield = useMemo<'SHOTGUN' | 'PISTOL' | 'UNDER_CENTER' | 'SPLIT_BACKS' | 'DIAMOND'>(() => {
    if (selectedPreset === 'I_FORM_PRO') return 'UNDER_CENTER';
    const b = String(backfield || '').toUpperCase();
    const f = String(formation || '').toUpperCase();
    if (b.includes('DIAMOND') || f.includes('DIAMOND')) return 'DIAMOND';
    if (b.includes('SPLIT') || f.includes('SPLIT') || b.includes('DUAL')) return 'SPLIT_BACKS';
    if (b.includes('PISTOL') || f.includes('PISTOL')) return 'PISTOL';
    if (b.includes('UNDER') || f.includes('UNDER') || b.includes('I_FORM') || f.includes('I-FORM') || f.includes('PRO')) return 'UNDER_CENTER';
    return 'SHOTGUN';
  }, [selectedPreset, backfield, formation]);

  // Normalização do Front e Coverage defensivo
  const activeFront = useMemo(() => {
    const f = String(baseFront).toUpperCase();
    if (f.includes('TITE') || f.includes('MINT')) return 'TITE';
    if (f.includes('BEAR')) return 'BEAR';
    if (f.includes('ODD') || f.includes('OKIE') || f.includes('PENNY') || f.includes('3-4')) return 'ODD';
    if (f.includes('UNDER')) return 'UNDER';
    if (f.includes('EVEN')) return 'EVEN';
    return 'OVER';
  }, [baseFront]);

  const activeCoverage = useMemo(() => {
    const c = String(baseCoverage).toUpperCase();
    // Specific variants first: substring checks on generic families used to swallow them.
    if (c.includes('PALMS') || c.includes('2-READ') || c.includes('2 READ')) return '2-READ / PALMS';
    if (c.includes('COVER 6') || c.includes('QQH') || c.includes('QUARTER-QUARTER')) return 'COVER 6 / QQH';
    if (c.includes('TAMPA')) return 'TAMPA 2';
    if (c.includes('CLOUD')) return 'COVER 3 CLOUD';
    if (c.includes('COVER 0')) return 'COVER 0';
    if (c.includes('COVER 1') || c === 'MAN' || c.includes('MAN FREE') || c.includes('PRESS MAN')) return 'COVER 1';
    if (c.includes('COVER 2')) return 'COVER 2';
    if (c.includes('COVER 4') || c.includes('QUARTERS') || c.includes('MOD') || c.includes('MEG')) return 'COVER 4';
    if (c.includes('COVER 3')) return 'COVER 3 SKY';
    return 'UNKNOWN';
  }, [baseCoverage]);

  // Motor Tático de Contra-Ataque Inteligente (AI Auto-Counter Engine)
  const aiAutoCounter = useMemo(() => {
    const cov = String(activeCoverage || '').toUpperCase();
    const front = String(activeFront || '').toUpperCase();
    const isLeft = effectiveStrength === 'LEFT';

    if (cov.includes('COVER 3') || cov.includes('SKY') || cov.includes('3 SKY')) {
      return {
        conceptName: 'FLOOD / SAIL CONCEPT',
        recommendedPlayType: 'PASS',
        passConcept: 'FLOOD / SAIL',
        runFamily: 'OUTSIDE / WIDE ZONE',
        targetCoverage: 'COVER 3 SKY',
        conflictedDefender: isLeft ? 'SAM (Apex/Curl-Flat)' : 'SS (Sky Roll / Apex)',
        targetVoid: isLeft ? 'Seam / Sideline Void Esquerdo' : 'Honey Hole / Sideline Direito (14-16 yds)',
        strategy: 'Estiramento em 3 Níveis (3-Level Stretch): Coloca o defensor Apex em conflito vertical imediato entre o flat e o seam intermediário.',
        readProgression: [
          { step: '1', tempo: '0.0s - 1.2s', target: 'RB no Flat Curto', instruction: 'Gatilho no flat imediato. Se o defensor apex descer para cobrir, avançar para a leitura 2.' },
          { step: '2', tempo: '1.2s - 2.0s', target: 'WR-H no Sail (14 yds)', instruction: 'Janela primária de passe na brecha entre o Corner que recuou no 1/3 e o Safety que desceu.' },
          { step: '3', tempo: '2.0s+', target: 'WR-Z no Clearout / Scramble', instruction: 'Streak profundo limpando o 1/3 do CB; escape do pocket se houver pressão.' }
        ],
        coachingBadge: 'EXPLORAÇÃO MÁXIMA DE 1-HIGH SKY',
        coachingAdvice: 'Em 3x1 Trips contra Cover 3 Sky, o Strong Safety está dividido entre a ameaça do flat e o seam intermediário. A rota Sail corta exatamente na janela cega às suas costas.'
      };
    }

    if (cov.includes('COVER 2') || cov.includes('TAMPA')) {
      return {
        conceptName: 'SMASH & SEAM BIND',
        recommendedPlayType: 'PASS',
        passConcept: 'SMASH',
        runFamily: 'INSIDE ZONE',
        targetCoverage: cov.includes('TAMPA') ? 'TAMPA 2' : 'COVER 2',
        conflictedDefender: isLeft ? 'CB1 (Hard Flat)' : 'CB2 (Hard Flat)',
        targetVoid: 'Honey Hole na Sideline (16-18 yds)',
        strategy: 'High-Low no Cornerback de Flat: Cria janela inalcançável entre o cushion do Safety e o CB na linha de scrimmage.',
        readProgression: [
          { step: '1', tempo: '0.0s - 1.2s', target: 'WR-Z no Hitch (6 yds)', instruction: 'Se o Corner afundar respeitando a Corner route, passe rápido no Hitch.' },
          { step: '2', tempo: '1.2s - 2.0s', target: 'Slot/H no Corner (18 yds)', instruction: 'Se o Corner morder o Hitch no flat, disparar no Honey Hole antes do Safety chegar da hash.' },
          { step: '3', tempo: '2.0s+', target: 'RB no Check-Release', instruction: 'Válvula no meio do campo contra o recuo profundo dos linebackers.' }
        ],
        coachingBadge: 'PUNIÇÃO DE COBERTURA 2-HIGH',
        coachingAdvice: 'Contra Cover 2, a sideline entre 15 e 20 jardas (Honey Hole) é matematicamente vulnerável se o Safety profundo for atraído pelo Seam da hash.'
      };
    }

    if (cov.includes('COVER 4') || cov.includes('QUARTERS') || cov.includes('MATCH')) {
      return {
        conceptName: 'DAGGER CONCEPT (Dig + Seam Clearout)',
        recommendedPlayType: 'PASS',
        passConcept: 'DAGGER',
        runFamily: 'POWER',
        targetCoverage: 'COVER 4 QUARTERS',
        conflictedDefender: 'Mike Linebacker / Match Safety',
        targetVoid: 'Cratera Intermediária (15 yds no meio do campo)',
        strategy: 'Infiltração Vertical com Corte Interno: O Seam limpa o Safety de 1/4 profundo, criando uma cratera para a Dig route.',
        readProgression: [
          { step: '1', tempo: '0.0s - 1.5s', target: 'WR-H no Seam Limpador', instruction: 'Garante que o Safety seja puxado fundo respeitando a ameaça vertical.' },
          { step: '2', tempo: '1.5s - 2.2s', target: 'WR-X na Dig Route (15 yds)', instruction: 'Alvo primário disparando com força no meio do campo logo atrás do Mike.' },
          { step: '3', tempo: '2.2s+', target: 'TE no Underneath Drag', instruction: 'Válvula de segurança cruzando no 1º nível.' }
        ],
        coachingBadge: 'QUEBRA DE QUARTERS / MATCH',
        coachingAdvice: 'Quarters depende do Safety casar com a rota vertical do #2. A Dig route do #1 corta no espaço horizontal que o Safety acabou de abandonar.'
      };
    }

    if (cov.includes('COVER 1') || cov.includes('MAN')) {
      return {
        conceptName: 'MESH CONCEPT (Double Shallow Crossers)',
        recommendedPlayType: 'PASS',
        passConcept: 'MESH',
        runFamily: 'DRAW',
        targetCoverage: 'COVER 1 MAN-TO-MAN',
        conflictedDefender: 'Man Corners / Trail DBs',
        targetVoid: 'Linha Lateral Rasa / Pós-Rub Separation',
        strategy: 'Cruzamento Duplo Raso com Atrito Natural: Os dois recebedores cruzam a 4 jardas, gerando bloqueio natural (rub) e separação imediata.',
        readProgression: [
          { step: '1', tempo: '0.0s - 1.2s', target: 'WR-H no Cruzador Curto', instruction: 'Passar por debaixo do rub. Se desmarcar livre, disparar com precisão imediata.' },
          { step: '2', tempo: '1.2s - 1.8s', target: 'WR-Z no Cruzador Oposto', instruction: 'Passar rente ao cruzador; a colisão de corpos deixa o marcador para trás.' },
          { step: '3', tempo: '1.8s+', target: 'RB no Wheel / Out', instruction: 'Se linebacker colapsar no meio, o RB fica mano-a-mano com vantagem na borda.' }
        ],
        coachingBadge: 'MAN-COVERAGE KILLER',
        coachingAdvice: 'Em Cover 1, defensores em perseguição direta sofrem com cruzamentos rasos a menos de 5 jardas. O Mesh cria separação física garantida.'
      };
    }

    // Cover 0 Blitz / Padrão
    return {
      conceptName: 'Y-CROSS & HOT SLANTS',
      recommendedPlayType: 'PASS',
      passConcept: 'Y-CROSS',
      runFamily: 'INSIDE ZONE',
      targetCoverage: cov || 'BASE COVERAGE',
      conflictedDefender: 'Apex / Linebacker de Drop',
      targetVoid: 'Segundo Nível Diagonal',
      strategy: 'Travessia Horizontal Dinâmica: O Tight End corta horizontalmente sobre a cabeça dos LBs enquanto recebedores externos prendem os DBs.',
      readProgression: [
        { step: '1', tempo: '0.0s - 1.0s', target: 'WR no Slant Quente', instruction: 'Hot read imediato se houver blitz com 5+ defensores.' },
        { step: '2', tempo: '1.0s - 2.0s', target: 'TE #85 no Y-Cross', instruction: 'Alvo principal cruzando todo o campo em direção à sideline desprotegida.' },
        { step: '3', tempo: '2.0s+', target: 'RB no Checkdown', instruction: 'Escape imediato contra colapso de pocket.' }
      ],
      coachingBadge: 'CONTRA-ATAQUE UNIVERSAL',
      coachingAdvice: 'O Y-Cross é a jogada mais adaptável do futebol americano contra qualquer frente ou cobertura, permitindo resposta contra blitz ou zona.'
    };
  }, [activeCoverage, activeFront, effectiveStrength]);

  const handleSaveAutoCounter = () => {
    const newDesign: SavedPlayDesign = {
      id: `COUNTER-${Date.now()}`,
      name: `⚡ Contra-Ataque IA: ${aiAutoCounter.conceptName} vs ${activeCoverage || 'DEF'}`,
      createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      formation: selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || 'Auto AI'),
      playType: aiAutoCounter.recommendedPlayType,
      passConcept: aiAutoCounter.passConcept,
      runFamily: aiAutoCounter.runFamily,
      coverage: activeCoverage || 'BASE',
      front: activeFront || 'BASE',
      positions: customPositions,
      routes: customRoutes,
      notes: `Recomendação Copilot: ${aiAutoCounter.strategy} Leitura chave: ${aiAutoCounter.conflictedDefender}.`,
      snapId
    };

    const nextList = [newDesign, ...savedDesigns];
    setSavedDesigns(nextList);
    const persisted = writeScopedList(localStorage, countersKey, nextList);
    onSaveDesign?.(newDesign);
    setToastMessage(persisted
      ? tr('⚡ Contra-Ataque IA salvo com sucesso no Game Plan!')
      : tr('Contra-Ataque IA não foi salvo: entre com uma conta e selecione uma equipe.'));
  };

  // Inflexão inteligente de conceito tático da jogada
  // Zero-Fabrication: on a real snap (snapId present) never infer play type/concepts from
  // the formation name. Inference is only allowed for generic diagram boards without a snap.
  const isRealSnap = Boolean(snapId);

  const effectivePlayType = useMemo(() => {
    if (overrideRunConcept) return 'RUN';
    if (autoCounterActive) return aiAutoCounter.recommendedPlayType;
    if (playType && playType !== 'UNKNOWN') return playType.toUpperCase();
    if (isRealSnap) return 'UNKNOWN';
    const f = String(formation || '').toUpperCase();
    if (f.includes('I-FORM') || f.includes('HEAVY') || f.includes('JUMBO') || f.includes('ACE') || f.includes('TANK')) return 'RUN';
    return 'PASS';
  }, [overrideRunConcept, autoCounterActive, aiAutoCounter, playType, formation, isRealSnap]);

  const effectiveRunFamily = useMemo(() => {
    if (overrideRunConcept) return overrideRunConcept.toUpperCase();
    if (autoCounterActive) return String(aiAutoCounter.runFamily || 'UNKNOWN').toUpperCase();
    if (runFamily && runFamily !== 'UNKNOWN' && runFamily !== 'NONE') return runFamily.toUpperCase();
    if (isRealSnap) return 'UNKNOWN';
    const f = String(formation || '').toUpperCase();
    if (f.includes('I-FORM') || f.includes('PRO')) return 'POWER';
    if (f.includes('STRETCH') || f.includes('WIDE')) return 'OUTSIDE / WIDE ZONE';
    if (f.includes('COUNTER')) return 'COUNTER';
    return 'INSIDE ZONE';
  }, [overrideRunConcept, autoCounterActive, aiAutoCounter, runFamily, formation, isRealSnap]);

  const effectivePassConcept = useMemo(() => {
    if (autoCounterActive) return String(aiAutoCounter.passConcept || 'UNKNOWN').toUpperCase();
    if (passConcept && passConcept !== 'UNKNOWN' && passConcept !== 'OTHER') return passConcept.toUpperCase();
    if (isRealSnap) return 'UNKNOWN';
    const f = String(formation || '').toUpperCase();
    const fam = String(formationFamily || '').toUpperCase();
    if (f.includes('BUNCH') || fam.includes('BUNCH')) return 'FLOOD / SAIL';
    if (f.includes('STACK') || fam.includes('STACK')) return 'MESH';
    if (f.includes('EMPTY') || fam.includes('EMPTY')) return 'VERTICALS';
    if (f.includes('TREY') || f.includes('TRIO')) return 'DAGGER';
    if (f.includes('SLOT') || f.includes('TWINS')) return 'SMASH';
    return 'Y-CROSS';
  }, [autoCounterActive, aiAutoCounter, passConcept, formation, formationFamily, isRealSnap]);





  // -------------------------------------------------------------
  // GERAÇÃO DINÂMICA DOS 22 JOGADORES (11 ATAQUE x 11 DEFESA)
  // -------------------------------------------------------------
  // A real snap whose offense the Tagger could not name: no generic model is drawn as if it were a reading.
  const offenseUnread = selectedPreset === 'AUTO_AI' && !illustrative && Boolean(snapId) && isOffenseUnread({ formation, formationFamily, atSnapDistribution });
  const listedOffense = useMemo(() => (offenseUnread && offenseCensus ? censusSpots(offenseCensus, coachFacing) : { spots: [], skipped: 0 }), [offenseUnread, offenseCensus, coachFacing]);

  const players: TacticalPlayer[] = useMemo(() => {
    const list: TacticalPlayer[] = [];
    const isLeft = effectiveStrength === 'LEFT';
    const hasMotion = Boolean(motion && motion !== 'NONE' && motion !== 'UNKNOWN');

    // ==========================================
    // 1. ATAQUE (11 JOGADORES)
    // ==========================================
    // 5 Linemen ofensivos (Fixos na Linha de Scrimmage Y = 226, espaçamento de 36px)
    list.push(
      { id: 'LT', side: 'OFFENSE', position: 'LT', label: 'LT', x: 288, y: 226, unit: 'OL', role: 'Left Tackle', alignment: isLeft ? 'Strongside Tackle' : 'Blindside Tackle', responsibility: 'Proteção de borda e bloqueio de perímetro na zona externa' },
      { id: 'LG', side: 'OFFENSE', position: 'LG', label: 'LG', x: 324, y: 226, unit: 'OL', role: 'Left Guard', alignment: 'Interior Guard', responsibility: 'Combinação com o Center contra o Nose Tackle; trava do A-Gap' },
      { id: 'C',  side: 'OFFENSE', position: 'C',  label: 'C',  x: 360, y: 226, unit: 'OL', role: 'Center', alignment: 'Snapper no Ponto Zero', responsibility: 'Snap da bola, identificação do Mike LB e selamento do A-Gap' },
      { id: 'RG', side: 'OFFENSE', position: 'RG', label: 'RG', x: 396, y: 226, unit: 'OL', role: 'Right Guard', alignment: 'Interior Guard', responsibility: 'Bloqueio mano-a-mano contra o DT interior no B-Gap' },
      { id: 'RT', side: 'OFFENSE', position: 'RT', label: 'RT', x: 432, y: 226, unit: 'OL', role: 'Right Tackle', alignment: isLeft ? 'Weakside Tackle' : 'Strongside Tackle', responsibility: 'Bloqueio de contenção contra o DE na borda forte/fraca' }
    );

        // Quarterback (Posicionado de acordo com o backfield detectado pela IA)
    if (effectiveBackfield === 'PISTOL' || effectiveBackfield === 'DIAMOND') {
      list.push({ id: 'QB', side: 'OFFENSE', position: 'QB', label: 'QB', x: 360, y: 256, unit: 'QB', role: 'Quarterback', alignment: 'Pistol (4 yds)', responsibility: 'Leitura pré-snap da casca e gatilho rápido no play-action' });
    } else if (effectiveBackfield === 'UNDER_CENTER') {
      list.push({ id: 'QB', side: 'OFFENSE', position: 'QB', label: 'QB', x: 360, y: 236, unit: 'QB', role: 'Quarterback', alignment: 'Under Center (T=0)', responsibility: 'Snap sob o Center; abertura direta para handoff ou dropback' });
    } else {
      list.push({ id: 'QB', side: 'OFFENSE', position: 'QB', label: 'QB', x: 360, y: 270, unit: 'QB', role: 'Quarterback', alignment: 'Shotgun (5 yds)', responsibility: 'Leitura da casca dos safeties (MOFC/MOFO) e distribuição de passe' });
    }

    // Running Back(s) / Fullbacks
    const fUpper = String(formation || '').toUpperCase();
    const isIForm = fUpper.includes('I-FORM') || effectiveBackfield === 'UNDER_CENTER';

    if (effectiveGeometry === 'EMPTY') {
      list.push({ id: 'RB', side: 'OFFENSE', position: 'RB', label: 'RB', x: isLeft ? 260 : 460, y: 236, unit: 'SKILL', role: 'Running Back (Flexed)', alignment: isLeft ? 'Slot Left Flex' : 'Slot Right Flex', responsibility: 'Ataque ao flat imediato ou rota de segurança no seam' });
    } else if (effectiveBackfield === 'DIAMOND') {
      list.push(
        { id: 'FB1', side: 'OFFENSE', position: 'FB', label: 'FB1', x: 326, y: 262, unit: 'SKILL', role: 'Wing / Lead Back', alignment: 'Offset Left Wing', responsibility: 'Lead block no A/B Gap ou rota no flat' },
        { id: 'FB2', side: 'OFFENSE', position: 'FB', label: 'FB2', x: 394, y: 262, unit: 'SKILL', role: 'Wing / Lead Back', alignment: 'Offset Right Wing', responsibility: 'Lead block no perímetro ou rota flat' },
        { id: 'RB',  side: 'OFFENSE', position: 'RB', label: 'TB',  x: 360, y: 298, unit: 'SKILL', role: 'Tailback', alignment: 'Deep Pistol Tailback', responsibility: 'Corrida downhill com leitura dupla de wings' }
      );
    } else if (effectiveBackfield === 'SPLIT_BACKS') {
      list.push(
        { id: 'RB1', side: 'OFFENSE', position: 'RB', label: 'RB1', x: 326, y: 270, unit: 'SKILL', role: 'Halfback Left', alignment: 'Dual Offset Left', responsibility: 'Pass protection ou rota swing/flare' },
        { id: 'RB2', side: 'OFFENSE', position: 'RB', label: 'RB2', x: 394, y: 270, unit: 'SKILL', role: 'Halfback Right', alignment: 'Dual Offset Right', responsibility: 'Zone handoff ou check-release flat' }
      );
    } else if (isIForm && (effectiveGeometry === 'HEAVY' || fUpper.includes('I-FORM') || selectedPreset === 'I_FORM_PRO')) {
      list.push(
        { id: 'FB', side: 'OFFENSE', position: 'FB', label: 'FB', x: 360, y: 264, unit: 'SKILL', role: 'Fullback (Lead)', alignment: 'I-Form Tandem Lead (3 yds)', responsibility: 'Bloqueio de ponto de ataque no Mike/Sam LB' },
        { id: 'TB', side: 'OFFENSE', position: 'RB', label: 'TB', x: 360, y: 294, unit: 'SKILL', role: 'Tailback (Deep)', alignment: 'I-Form Deep Tailback (6 yds)', responsibility: 'Corrida Power/Iso downhill atacando a brecha' }
      );
    } else if (effectiveBackfield === 'PISTOL') {
      list.push({ id: 'RB', side: 'OFFENSE', position: 'RB', label: 'RB', x: 360, y: 298, unit: 'SKILL', role: 'Running Back', alignment: 'Deep Pistol (7 yds)', responsibility: 'Corrida downhill em Gap A/B com leitura das dobras da OL' });
    } else if (effectiveBackfield === 'UNDER_CENTER') {
      list.push({ id: 'RB', side: 'OFFENSE', position: 'RB', label: 'RB', x: 360, y: 286, unit: 'SKILL', role: 'Running Back', alignment: 'Singleback Deep (6 yds)', responsibility: 'Corrida em Inside/Outside Zone com corte de leitura no backside' });
    } else {
      // O lado do back vem do rótulo ("SHOTGUN OFFSET RIGHT") quando o Tagger o leu; senão, oposto ao lado de força como antes.
      const offsetSide = offsetSideFromBackfield(backfield);
      const backRight = offsetSide ? offsetSide === 'RIGHT' : isLeft;
      const rbX = backRight ? 394 : 326;
      list.push({ id: 'RB', side: 'OFFENSE', position: 'RB', label: 'RB', x: rbX, y: 270, unit: 'SKILL', role: 'Running Back', alignment: backRight ? 'Offset Right' : 'Offset Left', responsibility: 'Zone Read oposto ao Trips ou check-release para a válvula no flat' });
    }

        // Recebedores e Tight Ends (Distribuídos com base na geometria e força da IA)
    if (effectiveGeometry === 'TREY') {
      // TREY: TE (Y) acoplado na linha no lado dos 3 recebedores + 2 WRs abertos fora + 1 WR solo backside
      if (isLeft) {
        list.push(
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 95, y: 226, unit: 'SKILL', role: 'Field WR #1', alignment: 'Wide Left Outside #1', responsibility: 'Rota vertical limpando o CB1' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 185, y: 236, unit: 'SKILL', role: 'Slot WR #2', alignment: 'Trey Slot Left #2', responsibility: 'Rota Option / Out atacando o defensor de apex', inMotion: hasMotion },
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 252, y: 226, unit: 'SKILL', role: 'Tight End Inline (Y)', alignment: 'Trey Inline Attached Left #3', responsibility: 'Extensão de borda forte (Gap C) ou rota Seam vertical' },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 620, y: 226, unit: 'SKILL', role: 'Boundary Split End (Solo)', alignment: 'Boundary Isolated Right', responsibility: 'Isolamento individual mano-a-mano contra o CB2' }
        );
      } else {
        list.push(
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 105, y: 226, unit: 'SKILL', role: 'Boundary Split End (Solo)', alignment: 'Boundary Isolated Left', responsibility: 'Isolamento individual mano-a-mano contra o CB1' },
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 468, y: 226, unit: 'SKILL', role: 'Tight End Inline (Y)', alignment: 'Trey Inline Attached Right #3', responsibility: 'Extensão de borda forte (Gap C) ou rota Seam vertical' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 535, y: 236, unit: 'SKILL', role: 'Slot Receiver #2', alignment: 'Trey Slot Right #2', responsibility: 'Rota Bubble Screen ou Out atacando o apex defender', inMotion: hasMotion },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 625, y: 236, unit: 'SKILL', role: 'Field Flanker #1', alignment: 'Trey Outside Right #1', responsibility: 'Rota Comeback ou Go limpando o deep 1/3 do cornerback' }
        );
      }
    } else if (effectiveGeometry === 'TRIO') {
      // TRIO: 3 recebedores puros destacados no lado forte + TE acoplado no lado oposto (solo)
      if (isLeft) {
        list.push(
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 95, y: 226, unit: 'SKILL', role: 'Trio Outside WR #1', alignment: 'Wide Left Outside', responsibility: 'Rota vertical profunda limpando o terço externo' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 175, y: 236, unit: 'SKILL', role: 'Trio Middle Slot #2', alignment: 'Slot Left #2', responsibility: 'Rota Seam atacando a brecha entre CB e Safety', inMotion: hasMotion },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 240, y: 236, unit: 'SKILL', role: 'Trio Inside Slot #3', alignment: 'Slot Left #3', responsibility: 'Rota Flat ou Drag rápida no conflito de apex' },
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 468, y: 226, unit: 'SKILL', role: 'Tight End Backside (Y)', alignment: 'Inline Attached Backside Right', responsibility: 'Bloqueio de proteção de borda ou rota Drag' }
        );
      } else {
        list.push(
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 252, y: 226, unit: 'SKILL', role: 'Tight End Backside (Y)', alignment: 'Inline Attached Backside Left', responsibility: 'Bloqueio de proteção de borda ou rota Drag' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 480, y: 236, unit: 'SKILL', role: 'Trio Inside Slot #3', alignment: 'Slot Right #3', responsibility: 'Rota Flat ou Drag rápida no conflito de apex', inMotion: hasMotion },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 555, y: 236, unit: 'SKILL', role: 'Trio Middle Slot #2', alignment: 'Slot Right #2', responsibility: 'Rota Seam atacando a brecha entre CB e Safety' },
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 625, y: 226, unit: 'SKILL', role: 'Trio Outside WR #1', alignment: 'Wide Right Outside', responsibility: 'Rota vertical profunda limpando o terço externo' }
        );
      }
    } else if (effectiveGeometry === 'ACE') {
      // ACE (12P Equilibrado): 1 TE em cada ponta da OL + 2 WRs abertos nas extremidades
      list.push(
        { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 95, y: 226, unit: 'SKILL', role: 'Split End Left', alignment: 'Wide Left Outside', responsibility: 'Rota isolada no deep third ou curl' },
        { id: 'Y1', side: 'OFFENSE', position: 'Y', label: 'Y1', x: 252, y: 226, unit: 'SKILL', role: 'Tight End Left (Y)', alignment: 'Inline Attached Left', responsibility: 'Bloqueio de D-Gap esquerdo ou rota flat' },
        { id: 'Y2', side: 'OFFENSE', position: 'U', label: 'Y2', x: 468, y: 226, unit: 'SKILL', role: 'Tight End Right (U)', alignment: 'Inline Attached Right', responsibility: 'Bloqueio de D-Gap direito ou rota seam' },
        { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 625, y: 226, unit: 'SKILL', role: 'Flanker Right', alignment: 'Wide Right Outside', responsibility: 'Rota post ou comeback no sideline' }
      );
    } else if (effectiveGeometry === 'SLOT') {
      // PRO TWINS / SLOT: 1 TE acoplado de um lado, 2 WRs do lado oposto
      if (isLeft) {
        list.push(
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 95, y: 226, unit: 'SKILL', role: 'Boundary Split End', alignment: 'Wide Left', responsibility: 'Isolamento de borda fraca' },
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 252, y: 226, unit: 'SKILL', role: 'Tight End Inline', alignment: 'Inline Attached Left', responsibility: 'Bloqueio forte no ponto de ataque' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 515, y: 236, unit: 'SKILL', role: 'Slot Receiver', alignment: 'Twins Slot Right', responsibility: 'Rota out / bubble atacando o apex defender', inMotion: hasMotion },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 625, y: 226, unit: 'SKILL', role: 'Field Flanker', alignment: 'Twins Outside Right', responsibility: 'Rota go / post profunda' }
        );
      } else {
        list.push(
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 95, y: 226, unit: 'SKILL', role: 'Field Flanker', alignment: 'Twins Outside Left', responsibility: 'Rota go / post profunda' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 205, y: 236, unit: 'SKILL', role: 'Slot Receiver', alignment: 'Twins Slot Left', responsibility: 'Rota out / bubble atacando o apex defender', inMotion: hasMotion },
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 468, y: 226, unit: 'SKILL', role: 'Tight End Inline', alignment: 'Inline Attached Right', responsibility: 'Bloqueio forte no ponto de ataque' },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 625, y: 226, unit: 'SKILL', role: 'Boundary Split End', alignment: 'Wide Right', responsibility: 'Isolamento de borda fraca' }
        );
      }
    } else if (effectiveGeometry === 'TRIPS') {
      if (isLeft) {
        // TRIPS LEFT (3 recebedores na esquerda, 1 isolado na direita)
        list.push(
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 95, y: 226, unit: 'SKILL', role: 'Field WR #1', alignment: 'Wide Left Outside #1', responsibility: 'Rota vertical para empurrar o CB1 para o fundo' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 185, y: 236, unit: 'SKILL', role: 'Slot WR #2', alignment: 'Trips Slot Left #2', responsibility: 'Rota option / out atacando o defensor de apex', inMotion: hasMotion },
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 252, y: 226, unit: 'SKILL', role: 'Tight End / Inside Slot', alignment: 'Attached / Wing Left (Y)', responsibility: 'Bloqueio de gap C ou rota seam atacando o meio do campo' },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 620, y: 226, unit: 'SKILL', role: 'Boundary Split End (Solo)', alignment: 'Boundary Isolated Right', responsibility: 'Mano-a-mano isolado contra o CB2 no lado fraco' }
        );
      } else {
        // TRIPS RIGHT (3 recebedores na direita, 1 isolado na esquerda)
        list.push(
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 105, y: 226, unit: 'SKILL', role: 'Boundary Split End (Solo)', alignment: 'Boundary Isolated Left', responsibility: 'Mano-a-mano isolado contra o CB1 no lado fraco' },
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 468, y: 226, unit: 'SKILL', role: 'Tight End (TE)', alignment: 'Inline Right (Y)', responsibility: 'Extensão da linha de scrimmage ou rota Seam/Drag vertical' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 535, y: 236, unit: 'SKILL', role: 'Slot Receiver #2', alignment: 'Trips Slot Right #2', responsibility: 'Rota Out / Bubble Screen atacando o apex defender', inMotion: hasMotion },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 625, y: 236, unit: 'SKILL', role: 'Field Flanker #1', alignment: 'Trips Outside Right #1', responsibility: 'Rota Vertical ou Comeback para limpar o deep 1/3 do cornerback' }
        );
      }
    } else if (effectiveGeometry === 'BUNCH') {
      if (isLeft) {
        // BUNCH LEFT
        list.push(
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 200, y: 226, unit: 'SKILL', role: 'Bunch Point (TE/WR)', alignment: 'Bunch Point Left', responsibility: 'Rota vertical limpadora para os recebedores do cluster' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 228, y: 242, unit: 'SKILL', role: 'Bunch Inside Wing', alignment: 'Bunch Wing Inside', responsibility: 'Rota wheel ou flat cruzado rápido no perímetro' },
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 172, y: 242, unit: 'SKILL', role: 'Bunch Outside Wing', alignment: 'Bunch Wing Outside', responsibility: 'Rota shallow drag criando atrito nos defensores' },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 620, y: 226, unit: 'SKILL', role: 'Solo WR Right', alignment: 'Isolated Right', responsibility: 'Isolamento individual no lado da fronteira' }
        );
      } else {
        // BUNCH RIGHT
        list.push(
          { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 105, y: 226, unit: 'SKILL', role: 'Solo WR Left', alignment: 'Isolated Left', responsibility: 'Isolamento individual no lado da fronteira' },
          { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 520, y: 226, unit: 'SKILL', role: 'Bunch Point (TE/WR)', alignment: 'Bunch Point Right', responsibility: 'Rota vertical limpadora para os recebedores do cluster' },
          { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 492, y: 242, unit: 'SKILL', role: 'Bunch Inside Wing', alignment: 'Bunch Wing Inside', responsibility: 'Rota flat cruzado rápido no perímetro' },
          { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 548, y: 242, unit: 'SKILL', role: 'Bunch Outside Wing', alignment: 'Bunch Wing Outside', responsibility: 'Rota corner ou wheel atacando o cover-2/3' }
        );
      }
    } else if (effectiveGeometry === 'STACK') {
      list.push(
        { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 105, y: 226, unit: 'SKILL', role: 'Solo WR Left', alignment: 'Boundary Isolated', responsibility: 'Isolamento no lado fraco' },
        { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 468, y: 226, unit: 'SKILL', role: 'Tight End', alignment: 'Inline Right (Y)', responsibility: 'Bloqueio de gap C ou rota Seam' },
        { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 580, y: 226, unit: 'SKILL', role: 'Stack Point WR', alignment: 'Stack Point On-Line', responsibility: 'Liberação direta e bloqueio de tela' },
        { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 580, y: 242, unit: 'SKILL', role: 'Stack Off WR', alignment: 'Stack Off-Line Behind', responsibility: 'Liberação livre sem press do cornerback' }
      );
    } else if (effectiveGeometry === 'DOUBLES') {
      // 2x2 EQUILIBRADO
      list.push(
        { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 105, y: 226, unit: 'SKILL', role: 'Split End (WR1)', alignment: 'Wide Left', responsibility: 'Rota isolada no deep third ou curl' },
        { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 215, y: 236, unit: 'SKILL', role: 'Slot Left (WR2)', alignment: 'Slot Left', responsibility: 'Ataque ao seam ou shallow crosser', inMotion: hasMotion },
        { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 505, y: 236, unit: 'SKILL', role: 'Slot / Flex TE', alignment: 'Slot Right', responsibility: 'Rota Stick ou Corner no espaço intermediário' },
        { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 625, y: 226, unit: 'SKILL', role: 'Flanker (WR3)', alignment: 'Wide Right', responsibility: 'Ataque profundo ou speed out' }
      );
    } else if (effectiveGeometry === 'EMPTY') {
      // EMPTY (5 recebedores abertos)
      list.push(
        { id: 'X', side: 'OFFENSE', position: 'X', label: 'X', x: 95,  y: 226, unit: 'SKILL', role: 'Boundary WR', alignment: 'Wide Left #1', responsibility: 'Fade / Back-shoulder contra marcação homem-a-homem' },
        { id: 'H', side: 'OFFENSE', position: 'H', label: 'H', x: 185, y: 236, unit: 'SKILL', role: 'Slot Left #2', alignment: 'Slot Left', responsibility: 'Quick slant ou rota slant-arrow' },
        { id: 'Y', side: 'OFFENSE', position: 'Y', label: 'Y', x: 535, y: 236, unit: 'SKILL', role: 'Slot Right #2', alignment: 'Slot Right', responsibility: 'Seam vertical dividindo os safeties' },
        { id: 'Z', side: 'OFFENSE', position: 'Z', label: 'Z', x: 630, y: 226, unit: 'SKILL', role: 'Field WR #1', alignment: 'Wide Right', responsibility: 'Clear-out profundo limpando o cornerback' }
      );
    } else {
      // HEAVY ACE (12P / 2 TEs)
      list.push(
        { id: 'X',  side: 'OFFENSE', position: 'X',  label: 'X',  x: 105, y: 226, unit: 'SKILL', role: 'Boundary WR', alignment: 'Wide Left', responsibility: 'Isolamento de perimeter block ou rota profunda' },
        { id: 'Y',  side: 'OFFENSE', position: 'Y',  label: 'Y',  x: 468, y: 226, unit: 'SKILL', role: 'Tight End #1 (Y)', alignment: 'Inline Right (Y)', responsibility: 'Bloqueio de gap C ou rota flat' },
        { id: 'Y2', side: 'OFFENSE', position: 'U',  label: 'U',  x: 498, y: 238, unit: 'SKILL', role: 'Tight End #2 (Wing)', alignment: 'Wing Right (U)', responsibility: 'Lead blocker no Power/Duo ou rota wheel' },
        { id: 'Z',  side: 'OFFENSE', position: 'Z',  label: 'Z',  x: 625, y: 236, unit: 'SKILL', role: 'Field WR', alignment: 'Wide Right', responsibility: 'Rota post ou comeback no sideline' }
      );
    }

    // ==========================================
    // 2. DEFESA (11 JOGADORES)
    // ==========================================
    // O alinhamento defensivo reage dinamicamente ao Lado de Força e à Frente da IA!
    if (activeFront === 'TITE') {
      // Frente Tite / Mint (4i - 0 - 4i)
      list.push(
        { id: 'NT',   side: 'DEFENSE', position: 'NT',   label: 'NT',   x: 360, y: 194, unit: 'DL', role: '0-Tech Nose Tackle', alignment: 'Head-up no Center', responsibility: 'Controlar ambos os A-Gaps em técnica two-gap; congestiona o miolo' },
        { id: 'DE_L', side: 'DEFENSE', position: '4i',   label: '4i',   x: 300, y: 194, unit: 'DL', role: '4i-Tech Defensive End', alignment: 'Ombro interno do LT', responsibility: 'Preencher o B-Gap esquerdo e anular dobras de bloqueio' },
        { id: 'DE_R', side: 'DEFENSE', position: '4i',   label: '4i',   x: 420, y: 194, unit: 'DL', role: '4i-Tech Defensive End', alignment: 'Ombro interno do RT', responsibility: 'Preencher o B-Gap direito e forçar a corrida para fora' },
        { id: 'EDGE_L', side: 'DEFENSE', position: 'W-ED', label: 'ED', x: 250, y: 188, unit: 'LB', role: 'Edge Rusher Esquerdo', alignment: '9-Tech fora do Tackle', responsibility: 'Contenção externa do quarterback e proteção de D-Gap' },
        { id: 'EDGE_R', side: 'DEFENSE', position: 'S-ED', label: 'SAM', x: 495, y: 188, unit: 'LB', role: 'Edge Rusher Direito', alignment: '7-Tech fora do TE', responsibility: 'Set the edge contra o Tight End' },
        { id: 'MIKE', side: 'DEFENSE', position: 'MIKE', label: 'MLB',  x: 340, y: 160, unit: 'LB', role: 'Mike Linebacker', alignment: 'A-Gap / Flow', responsibility: 'Leitura rápida de corrida no interior ou gancho central no passe' },
        { id: 'WILL', side: 'DEFENSE', position: 'WILL', label: 'WLB',  x: 385, y: 160, unit: 'LB', role: 'Will Linebacker', alignment: 'B-Gap / Flow', responsibility: 'Scrape para o perímetro ou marcação do RB no flat' }
      );
    } else if (activeFront === 'UNDER') {
      // Frente Under (o 3-Tech alinha no lado FRACO, 1-Tech no lado FORTE)
      const dt3X = isLeft ? 414 : 306; // 3-tech no lado fraco
      const nt1X = isLeft ? 342 : 378; // 1-tech no lado forte
      list.push(
        { id: 'DE_W', side: 'DEFENSE', position: 'DE',   label: 'DE',   x: isLeft ? 490 : 260, y: 194, unit: 'DL', role: 'Weakside Rush End', alignment: '5-Tech lado fraco', responsibility: 'Pass rush veloz no perímetro fraco' },
        { id: 'DT_3', side: 'DEFENSE', position: '3T',   label: '3T',   x: dt3X, y: 194, unit: 'DL', role: '3-Technique DT', alignment: 'B-Gap Fraco (Under)', responsibility: 'Agressão penetradora no B-Gap fraco' },
        { id: 'NT_1', side: 'DEFENSE', position: '1T',   label: '1T',   x: nt1X, y: 194, unit: 'DL', role: '1-Technique Nose', alignment: 'A-Gap Forte (Under)', responsibility: 'Prender o A-gap forte e ocupar dois homens na OL' },
        { id: 'DE_S', side: 'DEFENSE', position: '5T',   label: '5T',   x: isLeft ? 250 : 450, y: 194, unit: 'DL', role: 'Strongside Big End', alignment: '5-Tech lado forte', responsibility: 'Contenção interna do C-gap' },
        { id: 'SAM',  side: 'DEFENSE', position: 'SAM',  label: 'SAM',  x: isLeft ? 220 : 495, y: 194, unit: 'LB', role: 'Sam Linebacker', alignment: 'Na linha lado forte', responsibility: 'Jam no Tight End e contenção da borda' },
        { id: 'MIKE', side: 'DEFENSE', position: 'MIKE', label: 'MLB',  x: isLeft ? 380 : 342, y: 164, unit: 'LB', role: 'Mike Linebacker', alignment: 'Miolo defensivo', responsibility: 'Atacar o A-gap fraco em caso de corrida' },
        { id: 'WILL', side: 'DEFENSE', position: 'WILL', label: 'WLB',  x: isLeft ? 320 : 395, y: 164, unit: 'LB', role: 'Will Linebacker', alignment: 'Stack atrás do 5T', responsibility: 'Apoio de corrida e marcação de RB no passe' }
      );
    } else if (activeFront === 'ODD' || activeFront === 'BEAR') {
      // ODD (3-4 base / Okie / Penny): 0-tech nose + two 4i/5 ends + 2 OLBs on the edges.
      // BEAR: 0 + two 3-techs covering C-G-G (tackle/guard/center all covered) + edges.
      const isBear = activeFront === 'BEAR';
      const endL = isBear ? 324 : 288;
      const endR = isBear ? 396 : 432;
      list.push(
        { id: 'NT',   side: 'DEFENSE', position: '0T',   label: '0T',   x: 360, y: 194, unit: 'DL', role: 'Nose Tackle', alignment: '0-Tech head-up no Center', responsibility: 'Two-gap nos A-gaps' },
        { id: 'DE_L', side: 'DEFENSE', position: isBear ? '3T' : '4i', label: isBear ? '3T' : '4i', x: endL, y: 194, unit: 'DL', role: isBear ? '3-Tech (Bear)' : 'Defensive End', alignment: isBear ? 'Ombro externo do LG' : 'Ombro interno do LT', responsibility: 'B-gap esquerdo' },
        { id: 'DE_R', side: 'DEFENSE', position: isBear ? '3T' : '4i', label: isBear ? '3T' : '4i', x: endR, y: 194, unit: 'DL', role: isBear ? '3-Tech (Bear)' : 'Defensive End', alignment: isBear ? 'Ombro externo do RG' : 'Ombro interno do RT', responsibility: 'B-gap direito' },
        { id: 'OLB_L', side: 'DEFENSE', position: 'OLB', label: 'OLB', x: 255, y: 190, unit: 'LB', role: 'Outside Linebacker', alignment: '5/9-Tech borda esquerda', responsibility: 'Contenção / C-D gap' },
        { id: 'OLB_R', side: 'DEFENSE', position: 'OLB', label: 'OLB', x: 465, y: 190, unit: 'LB', role: 'Outside Linebacker', alignment: '5/9-Tech borda direita', responsibility: 'Contenção / C-D gap' },
        { id: 'MIKE', side: 'DEFENSE', position: 'MIKE', label: 'MLB', x: 338, y: 162, unit: 'LB', role: 'Inside Linebacker', alignment: 'Stack A/B esquerdo', responsibility: 'Fit interno' },
        { id: 'WILL', side: 'DEFENSE', position: 'WILL', label: 'WLB', x: 382, y: 162, unit: 'LB', role: 'Inside Linebacker', alignment: 'Stack A/B direito', responsibility: 'Fit interno' }
      );
    } else if (activeFront === 'EVEN') {
      // EVEN: two 3-techs (or 2i) + two 5-techs, two stacked LBs, nickel apexed.
      const nickelX = isLeft ? 185 : 535;
      list.push(
        { id: 'DE_L', side: 'DEFENSE', position: '5T', label: '5T', x: 270, y: 194, unit: 'DL', role: 'Defensive End', alignment: '5-Tech esquerdo', responsibility: 'C-gap esquerdo' },
        { id: 'DT_L', side: 'DEFENSE', position: '3T', label: '3T', x: 318, y: 194, unit: 'DL', role: 'Defensive Tackle', alignment: '3-Tech esquerdo', responsibility: 'B-gap esquerdo' },
        { id: 'DT_R', side: 'DEFENSE', position: '3T', label: '3T', x: 402, y: 194, unit: 'DL', role: 'Defensive Tackle', alignment: '3-Tech direito', responsibility: 'B-gap direito' },
        { id: 'DE_R', side: 'DEFENSE', position: '5T', label: '5T', x: 450, y: 194, unit: 'DL', role: 'Defensive End', alignment: '5-Tech direito', responsibility: 'C-gap direito' },
        { id: 'MIKE', side: 'DEFENSE', position: 'MIKE', label: 'MLB', x: 342, y: 164, unit: 'LB', role: 'Mike Linebacker', alignment: 'A-gap esquerdo', responsibility: 'A-gap' },
        { id: 'WILL', side: 'DEFENSE', position: 'WILL', label: 'WLB', x: 378, y: 164, unit: 'LB', role: 'Will Linebacker', alignment: 'A-gap direito', responsibility: 'A-gap' },
        { id: 'NCK',  side: 'DEFENSE', position: 'NCK', label: 'NCK', x: nickelX, y: 180, unit: 'DB', role: 'Nickel', alignment: 'Apex no slot', responsibility: 'Curl-flat / D-gap' }
      );
    } else {
      // Frente OVER Padrão (o 3-Tech alinha no lado FORTE da formação!)
      const dt3X = isLeft ? 306 : 414; // 3-Tech no lado da força
      const nt1X = isLeft ? 378 : 342; // 1-Tech no lado fraco
      const deStrongX = isLeft ? 250 : 490;
      const deWeakX = isLeft ? 455 : 265;
      const nickelX = isLeft ? 185 : 535;

      list.push(
        { id: 'DE_W', side: 'DEFENSE', position: 'W-DE', label: 'DE',   x: deWeakX, y: 194, unit: 'DL', role: 'Weakside Defensive End', alignment: '5-Tech Lado Fraco', responsibility: 'Contenção de bootleg e pass rush pela borda cega' },
        { id: 'NT_1', side: 'DEFENSE', position: '1T',   label: '1T',   x: nt1X, y: 194, unit: 'DL', role: '1-Technique Nose Tackle', alignment: 'A-Gap Fraco (Shade)', responsibility: 'Ocupa centro e guard; penetra no A-gap fraco' },
        { id: 'DT_3', side: 'DEFENSE', position: '3T',   label: '3T',   x: dt3X, y: 194, unit: 'DL', role: '3-Technique Under Tackle', alignment: 'B-Gap Forte (Over)', responsibility: 'Penetrador primário no B-Gap forte; destrói Inside Zone' },
        { id: 'DE_S', side: 'DEFENSE', position: 'S-DE', label: 'DE',   x: deStrongX, y: 194, unit: 'DL', role: 'Strongside Defensive End', alignment: '6/7-Tech Lado Forte', responsibility: 'Contenção da borda forte e pressão sobre o QB' },
        { id: 'WILL', side: 'DEFENSE', position: 'WILL', label: 'WLB',  x: isLeft ? 385 : 320, y: 164, unit: 'LB', role: 'Will Linebacker', alignment: 'Stack Lado Fraco', responsibility: 'Dispara no gap fraco ou marca curl/flat no passe' },
        { id: 'MIKE', side: 'DEFENSE', position: 'MIKE', label: 'MLB',  x: isLeft ? 335 : 380, y: 164, unit: 'LB', role: 'Mike Linebacker', alignment: 'Stack Lado Forte', responsibility: 'Comandante do box; preenche o A-gap forte e gancho médio' },
        { id: 'NCK',  side: 'DEFENSE', position: 'NCK',  label: 'NCK',  x: nickelX, y: 180, unit: 'DB', role: 'Nickel / Star DB', alignment: 'Apex no Slot Receiver', responsibility: 'Defensor de conflito (Apex): marca curl-flat e fecha o C-gap' }
      );
    }

    // Secundária (DBs) alinhada conforme a Cobertura e Lado de Força
    const strongCbX = isLeft ? 105 : 625;
    const weakCbX = isLeft ? 625 : 105;
    const strongSafX = isLeft ? 260 : 460;
    const weakSafX = isLeft ? 460 : 260;
    if (activeCoverage === 'TAMPA 2') {
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: 105, y: 195, unit: 'DB', role: 'Cornerback', alignment: 'Squat (5 yds)', responsibility: 'Flat esquerdo' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: 625, y: 195, unit: 'DB', role: 'Cornerback', alignment: 'Squat (5 yds)', responsibility: 'Flat direito' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: 250, y: 90, unit: 'DB', role: 'Free Safety', alignment: 'Deep Half (15 yds)', responsibility: 'Metade profunda esquerda' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: 470, y: 90, unit: 'DB', role: 'Strong Safety', alignment: 'Deep Half (15 yds)', responsibility: 'Metade profunda direita' }
      );
    } else if (activeCoverage === '2-READ / PALMS') {
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: 105, y: 180, unit: 'DB', role: 'Cornerback', alignment: 'Off 5 yds, alavanca externa', responsibility: 'Lê #2: #2 para fora = trava flat; vertical = carrega #1' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: 625, y: 180, unit: 'DB', role: 'Cornerback', alignment: 'Off 5 yds, alavanca externa', responsibility: 'Lê #2: #2 para fora = trava flat; vertical = carrega #1' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: 230, y: 120, unit: 'DB', role: 'Safety', alignment: '10-12 yds sobre #2', responsibility: 'Lê #2 vertical; senão capa #1 por cima' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: 490, y: 120, unit: 'DB', role: 'Safety', alignment: '10-12 yds sobre #2', responsibility: 'Lê #2 vertical; senão capa #1 por cima' }
      );
    } else if (activeCoverage === 'COVER 6 / QQH') {
      // Quarters to the strong/field side, Cover 2 (half + squat corner) to the weak side.
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: strongCbX, y: 140, unit: 'DB', role: 'Quarters Corner', alignment: 'Off 7-8 yds (lado forte)', responsibility: 'Deep 1/4 externo' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: strongSafX, y: 115, unit: 'DB', role: 'Quarters Safety', alignment: '10-12 yds sobre #2 (lado forte)', responsibility: 'Deep 1/4 interno / fit de corrida' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: weakCbX, y: 195, unit: 'DB', role: 'Cloud Corner', alignment: 'Squat 5 yds (lado fraco)', responsibility: 'Flat lado fraco' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: weakSafX, y: 90, unit: 'DB', role: 'Half Safety', alignment: 'Deep Half 15 yds (lado fraco)', responsibility: 'Metade profunda lado fraco' }
      );
    } else if (activeCoverage === 'COVER 3 CLOUD') {
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: strongCbX, y: 195, unit: 'DB', role: 'Cloud Corner', alignment: 'Squat 5 yds (lado forte)', responsibility: 'Flat forte' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: isLeft ? 170 : 550, y: 95, unit: 'DB', role: 'Safety (rota para 1/3)', alignment: 'Deep 1/3 externo forte', responsibility: 'Terço profundo forte' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: 360, y: 90, unit: 'DB', role: 'Free Safety', alignment: 'Deep Middle 1/3', responsibility: 'Terço central' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: weakCbX, y: 135, unit: 'DB', role: 'Cornerback', alignment: 'Bail 1/3 (lado fraco)', responsibility: 'Terço profundo fraco' }
      );
    } else if (activeCoverage === 'UNKNOWN') {
      // Zero-Fabrication: coverage not verified on film -> neutral alignment, no rotation implied.
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: 105, y: 165, unit: 'DB', role: 'Cornerback', alignment: 'Não verificada', responsibility: 'Cobertura não confirmada no vídeo' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: 625, y: 165, unit: 'DB', role: 'Cornerback', alignment: 'Não verificada', responsibility: 'Cobertura não confirmada no vídeo' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: 290, y: 105, unit: 'DB', role: 'Safety', alignment: 'Não verificada', responsibility: 'Cobertura não confirmada no vídeo' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: 430, y: 105, unit: 'DB', role: 'Safety', alignment: 'Não verificada', responsibility: 'Cobertura não confirmada no vídeo' }
      );
    } else if (activeCoverage === 'COVER 2') {
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: 105, y: 195, unit: 'DB', role: 'Boundary Cornerback', alignment: 'Press / Squat (5 yds)', responsibility: 'Hard Flat; força o recebedor para dentro e defende passes curtos' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: 625, y: 195, unit: 'DB', role: 'Field Cornerback', alignment: 'Press / Squat (5 yds)', responsibility: 'Hard Flat; impede rotas rápidas externas e telas' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: 260, y: 95,  unit: 'DB', role: 'Free Safety', alignment: 'Deep Half Left (15 yds)', responsibility: 'Responsável pela metade profunda esquerda do campo' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: 460, y: 95,  unit: 'DB', role: 'Strong Safety', alignment: 'Deep Half Right (15 yds)', responsibility: 'Responsável pela metade profunda direita do campo' }
      );
    } else if (activeCoverage === 'COVER 4') {
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: 105, y: 135, unit: 'DB', role: 'Boundary Cornerback', alignment: 'Off-Man / Quarters (8 yds)', responsibility: 'Deep 1/4 externo esquerdo; joga com alavanca externa' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: 625, y: 135, unit: 'DB', role: 'Field Cornerback', alignment: 'Off-Man / Quarters (8 yds)', responsibility: 'Deep 1/4 externo direito; casa com rota vertical do #1' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: 275, y: 110, unit: 'DB', role: 'Free Safety', alignment: 'Deep Quarter Inside Left', responsibility: 'Deep 1/4 interno; vigia rota vertical do recebedor #2' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: 445, y: 110, unit: 'DB', role: 'Strong Safety', alignment: 'Deep Quarter Inside Right', responsibility: 'Deep 1/4 interno forte; rouba o seam do slot WR' }
      );
    } else if (activeCoverage === 'COVER 1' || activeCoverage === 'COVER 0') {
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: 105, y: 175, unit: 'DB', role: 'Boundary Cornerback', alignment: 'Press Man', responsibility: 'Cobertura individual homem-a-homem travando o WR' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: 625, y: 175, unit: 'DB', role: 'Field Cornerback', alignment: 'Press Man', responsibility: 'Cobertura individual homem-a-homem travando o WR' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: isLeft ? 320 : 400, y: 140, unit: 'DB', role: 'Strong Safety (Robber)', alignment: 'Rat in the Hole / Robber', responsibility: 'Robber no meio do campo; pula em rotas cruzadas curtas' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: 360, y: 80,  unit: 'DB', role: 'Free Safety (Single High)', alignment: 'Post Safety Central', responsibility: 'Único protetor profundo; joga com os olhos no quarterback' }
      );
    } else {
      // COVER 3 SKY (A rotação Sky acontece no lado da força do passe!)
      const ssX = isLeft ? 260 : 460;
      list.push(
        { id: 'CB1', side: 'DEFENSE', position: 'CB1', label: 'CB', x: 105, y: 135, unit: 'DB', role: 'Boundary Cornerback', alignment: 'Bail / Deep 1/3 (7 yds)', responsibility: 'Deep 1/3 esquerdo; protege contra rotas Fade e Post' },
        { id: 'CB2', side: 'DEFENSE', position: 'CB2', label: 'CB', x: 625, y: 135, unit: 'DB', role: 'Field Cornerback', alignment: 'Bail / Deep 1/3 (7 yds)', responsibility: 'Deep 1/3 direito; protege o terço profundo do lado do campo' },
        { id: 'FS',  side: 'DEFENSE', position: 'FS',  label: 'FS', x: 360, y: 90,  unit: 'DB', role: 'Free Safety (Post Safety)', alignment: 'Deep Middle 1/3 (15 yds)', responsibility: 'Comandante da zona profunda central; defende Post e Seam' },
        { id: 'SS',  side: 'DEFENSE', position: 'SS',  label: 'SS', x: ssX, y: 155, unit: 'DB', role: 'Strong Safety (Sky Rotation)', alignment: isLeft ? 'Rotacionado Downhill Esquerda' : 'Rotacionado Downhill Direita', responsibility: 'ROTAÇÃO SKY: Cai no Curl-Flat forte pós-snap e fecha o 8º homem no box' }
      );
    }

    // Defesa base (4 DBs, ex.: 4-3): não existe nickel, o quinto defensor é o terceiro linebacker.
    if (isBaseDefense(baseDefensivePersonnel)) {
      const at = list.findIndex((p) => p.id === 'NCK');
      if (at >= 0) {
        const nickel = list[at];
        list[at] = { ...nickel, id: 'SAM', position: 'SAM', label: 'SAM', unit: 'LB', role: 'Sam Linebacker', alignment: 'Apex (4-3 base)', responsibility: 'Contenção da borda e curl-flat; sem nickel na defesa base', y: 170 };
      }
    }

    // The Film Tagger's reading of nickel side, DL techniques and LB spots (AI hypothesis) moves template markers only.
    if (selectedPreset === 'AUTO_AI' && !illustrative && defensiveAlignment) {
      const placed = applyDefensiveAlignment(list, defensiveAlignment);
      list.splice(0, list.length, ...placed);
    }
    // No coverage was read and the secondary was not placed: the pre-snap shell (1-high, 2-high, 0-high) still says how many
    // safeties are deep, so the neutral two-safety template must not contradict it.
    if (selectedPreset === 'AUTO_AI' && !illustrative && activeCoverage === 'UNKNOWN' && !(defensiveAlignment?.secondary?.length)) {
      const shaded = applyShellToSafeties(list, parseShell(shellPre));
      list.splice(0, list.length, ...shaded);
    }

    // No offensive formation was read: drop the template offense and show only the players the Tagger listed (AI hypothesis).
    if (offenseUnread) {
      const listed: TacticalPlayer[] = listedOffense.spots.map((s) => ({
        id: s.id, side: 'OFFENSE', position: s.role, label: s.role, x: s.x, y: s.y,
        unit: s.role === 'OL' ? 'OL' : s.role === 'QB' ? 'QB' : 'SKILL',
        role: s.role, alignment: 'Posição aproximada: lado e faixa lidos pela IA, não medidos no vídeo',
        responsibility: 'Sem leitura da formação: só os jogadores que a IA listou'
      }));
      list.splice(0, list.length, ...list.filter((p) => p.side === 'DEFENSE'), ...listed);
    }

    // Identity only comes from the coach: a roster athlete is attached to a field spot when the coach typed that
    // jersey for the spot AND the team's real profiles hold exactly one athlete with that number. Positions are
    // never matched to athletes by role or order (a box is not an identity).
    return list.map(p => {
      const custom = customJerseys[p.id];
      const matchedProfile = custom
        ? findProfileForCoachJersey(customRoster, p.side === 'DEFENSE' ? defenseTeam : offenseTeam, custom.jerseyNo)
        : undefined;
      const jerseyNo = custom ? custom.jerseyNo : undefined;
      const playerName = custom ? custom.playerName : undefined;

      return {
        ...p,
        jerseyNo,
        playerName,
        playerKey: matchedProfile?.playerKey,
        profile: matchedProfile
      };
    });
  }, [effectiveStrength, effectiveGeometry, effectiveBackfield, activeFront, activeCoverage, motion, customJerseys, customRoster, offenseTeam, defenseTeam, backfield, baseDefensivePersonnel, selectedPreset, illustrative, defensiveAlignment, shellPre, offenseUnread, listedOffense]);

  // -------------------------------------------------------------
  // MOTOR DE TRAJETÓRIAS E ROTAS TEMPORAIS (FASE 2)
  // -------------------------------------------------------------
  const trajectories = useMemo<PlayerTrajectory[]>(() => {
    const list: PlayerTrajectory[] = [];
    const isLeft = effectiveStrength === 'LEFT';

    players.forEach(p => {
      // 1. Motion pré-snap
      if (p.inMotion) {
        const motionStart = isLeft ? { x: 535, y: 236 } : { x: 185, y: 236 };
        const motionTarget = { x: p.x, y: p.y };
        list.push({
          id: p.id,
          type: 'PRE_SNAP_MOTION',
          label: fill(tr('Motion Pré-Snap ({strength})'), { strength: effectiveStrength }),
          pathD: `M ${motionStart.x} ${motionStart.y} Q 360 250 ${motionTarget.x} ${motionTarget.y}`,
          target: motionTarget,
          color: '#34d399',
          markerId: 'motionArrow',
          strokeDash: '3 3'
        });
      }

      // 2. Ataque (Zero-Fabrication: sem play type verificado, não desenhamos trajetórias ofensivas)
      if (p.side === 'OFFENSE' && effectivePlayType !== 'UNKNOWN' && !offenseUnread) {
        if (p.unit === 'OL') {
          if (effectivePlayType === 'RUN') {
            const isPuller = (effectiveRunFamily.includes('POWER') || effectiveRunFamily.includes('COUNTER')) &&
              ((!isLeft && p.id === 'LG') || (isLeft && p.id === 'RG'));
            if (isPuller) {
              const pullTarget = isLeft ? { x: 300, y: 200 } : { x: 420, y: 200 };
              list.push({
                id: p.id,
                type: 'RUN_PATH',
                label: 'Pull & Wrap',
                pathD: `M ${p.x} ${p.y} Q 360 238 ${pullTarget.x} ${pullTarget.y}`,
                target: pullTarget,
                color: '#fbbf24',
                markerId: 'runArrowAmber',
                strokeDash: '4 2'
              });
            } else {
              const driveTarget = { x: p.x, y: 210 };
              list.push({
                id: p.id,
                type: 'RUN_PATH',
                label: 'Combo Block',
                pathD: `M ${p.x} ${p.y} L ${driveTarget.x} ${driveTarget.y}`,
                target: driveTarget,
                color: '#fbbf24',
                markerId: 'runArrowAmber'
              });
            }
          } else {
            const passProTarget = { x: p.x, y: 234 };
            list.push({
              id: p.id,
              type: 'PASS_ROUTE',
              label: 'Pass Pro Pocket',
              pathD: `M ${p.x} ${p.y} L ${passProTarget.x} ${passProTarget.y}`,
              target: passProTarget,
              color: '#38bdf8',
              markerId: 'routeArrowCyan'
            });
          }
        } else if (p.unit === 'QB') {
          if (effectivePlayType === 'RUN') {
            const bootTarget = isLeft ? { x: 430, y: 250 } : { x: 290, y: 250 };
            list.push({
              id: p.id,
              type: 'RUN_PATH',
              label: 'Mesh Handoff / Boot Fake',
              pathD: `M ${p.x} ${p.y} Q 360 245 ${bootTarget.x} ${bootTarget.y}`,
              target: bootTarget,
              color: '#fbbf24',
              markerId: 'runArrowAmber'
            });
          } else {
            const dropTarget = { x: 360, y: p.y + 12 };
            list.push({
              id: p.id,
              type: 'PASS_ROUTE',
              label: 'Dropback Pocket',
              pathD: `M ${p.x} ${p.y} L ${dropTarget.x} ${dropTarget.y}`,
              target: dropTarget,
              color: '#38bdf8',
              markerId: 'routeArrowCyan'
            });
          }
        } else if (p.position === 'RB' || p.position === 'FB') {
          if (effectivePlayType === 'RUN') {
            if (effectiveRunFamily.includes('OUTSIDE') || effectiveRunFamily.includes('WIDE') || effectiveRunFamily.includes('STRETCH')) {
              const stretchTarget = isLeft ? { x: 220, y: 145 } : { x: 500, y: 145 };
              list.push({
                id: p.id,
                type: 'RUN_PATH',
                label: 'Outside Zone Stretch',
                pathD: `M ${p.x} ${p.y} Q ${isLeft ? 260 : 460} 240 ${stretchTarget.x} ${stretchTarget.y}`,
                target: stretchTarget,
                color: '#fbbf24',
                markerId: 'runArrowAmber'
              });
            } else if (effectiveRunFamily.includes('POWER')) {
              const powerTarget = isLeft ? { x: 300, y: 145 } : { x: 420, y: 145 };
              list.push({
                id: p.id,
                type: 'RUN_PATH',
                label: 'Power Gap Wrap',
                pathD: `M ${p.x} ${p.y} L ${powerTarget.x} ${powerTarget.y}`,
                target: powerTarget,
                color: '#fbbf24',
                markerId: 'runArrowAmber'
              });
            } else if (effectiveRunFamily.includes('COUNTER')) {
              const counterTarget = isLeft ? { x: 290, y: 145 } : { x: 430, y: 145 };
              list.push({
                id: p.id,
                type: 'RUN_PATH',
                label: 'Counter GT Cutback',
                pathD: `M ${p.x} ${p.y} Q ${isLeft ? 390 : 330} 275 ${counterTarget.x} ${counterTarget.y}`,
                target: counterTarget,
                color: '#fbbf24',
                markerId: 'runArrowAmber'
              });
            } else {
              const izTarget = isLeft ? { x: 330, y: 145 } : { x: 390, y: 145 };
              list.push({
                id: p.id,
                type: 'RUN_PATH',
                label: effectiveRunFamily === 'UNKNOWN' ? tr('Corrida (esquema não verificado)') : 'Inside Zone Cutback',
                pathD: `M ${p.x} ${p.y} Q 360 230 ${izTarget.x} ${izTarget.y}`,
                target: izTarget,
                color: '#fbbf24',
                markerId: 'runArrowAmber'
              });
            }
          } else {
            const flatTarget = p.x < 360 ? { x: 190, y: 215 } : { x: 530, y: 215 };
            list.push({
              id: p.id,
              type: 'PASS_ROUTE',
              label: 'Checkdown Flat',
              pathD: `M ${p.x} ${p.y} Q ${p.x < 360 ? 260 : 460} 240 ${flatTarget.x} ${flatTarget.y}`,
              target: flatTarget,
              color: '#38bdf8',
              markerId: 'routeArrowCyan'
            });
          }
        } else {
          // Recebedores e Tight Ends
          if (effectivePlayType === 'RUN') {
            const stalkTarget = { x: p.x, y: 195 };
            list.push({
              id: p.id,
              type: 'RUN_PATH',
              label: 'Stalk Block',
              pathD: `M ${p.x} ${p.y} L ${stalkTarget.x} ${stalkTarget.y}`,
              target: stalkTarget,
              color: '#fbbf24',
              markerId: 'runArrowAmber'
            });
          } else if (effectivePassConcept !== 'UNKNOWN') {
            if (effectivePassConcept === 'MESH') {
              if (p.id === 'H') {
                const target = { x: 480, y: 205 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Shallow Cross (5 yds)',
                  pathD: `M ${p.x} ${p.y} L ${p.x + 20} 205 L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else if (p.id === 'Y') {
                const target = { x: 240, y: 200 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Under Mesh Cross (5 yds)',
                  pathD: `M ${p.x} ${p.y} L ${p.x - 20} 200 L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else if (p.id === 'X') {
                const target = { x: 70, y: 95 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Corner Route (12 yds)',
                  pathD: `M ${p.x} ${p.y} L ${p.x} 150 L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else {
                const target = { x: p.x, y: 75 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Clear-out Go (18 yds)',
                  pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              }
            } else if (effectivePassConcept === 'DAGGER') {
              if (p.id === 'H' || (p.id === 'Y' && p.x > 360)) {
                const target = { x: p.x < 360 ? 260 : 490, y: 75 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Clear-out Seam (15 yds)',
                  pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else if (p.id === 'X') {
                const target = { x: 360, y: 160 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'In-Cut Dig (10 yds)',
                  pathD: `M ${p.x} ${p.y} L ${p.x} 160 L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else {
                const target = { x: p.x, y: 165 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Comeback (10 yds)',
                  pathD: `M ${p.x} ${p.y} L ${p.x} 150 L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              }
            } else if (effectivePassConcept === 'SMASH') {
              if (p.id === 'X' || p.id === 'Z') {
                const target = { x: p.x, y: 195 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Hitch (5 yds)',
                  pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else {
                const target = { x: p.x < 360 ? 75 : 645, y: 95 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Corner Route (12 yds)',
                  pathD: `M ${p.x} ${p.y} L ${p.x} 170 L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              }
            } else if (effectivePassConcept === 'FLOOD / SAIL') {
              if (p.id === 'Z' || (isLeft && p.id === 'X')) {
                const target = { x: p.x, y: 70 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Streak Clearout (18 yds)',
                  pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else if (p.id === 'H') {
                const target = isLeft ? { x: 75, y: 165 } : { x: 645, y: 165 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Sail / Out (10 yds)',
                  pathD: `M ${p.x} ${p.y} L ${p.x} 165 L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else {
                const target = isLeft ? { x: 95, y: 215 } : { x: 635, y: 215 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Quick Flat (3 yds)',
                  pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              }
            } else if (effectivePassConcept === 'Y-CROSS') {
              if (p.id === 'Y') {
                const target = { x: 190, y: 155 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Y-Cross over LBs (12 yds)',
                  pathD: `M ${p.x} ${p.y} Q 360 185 ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else if (p.id === 'X') {
                const target = { x: 260, y: 75 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Deep Post (15 yds)',
                  pathD: `M ${p.x} ${p.y} L ${p.x} 130 L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              } else {
                const target = { x: p.x, y: 80 };
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: 'Clear-out Go (18 yds)',
                  pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                  target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              }
            } else if (effectivePassConcept === 'VERTICALS') {
              const target = { x: p.x, y: 70 };
              list.push({
                id: p.id,
                type: 'PASS_ROUTE',
                label: 'Four Verts (18 yds)',
                pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                target,
                color: '#38bdf8',
                markerId: 'routeArrowCyan'
              });
            } else {
              // Concept route trees. Outside = X/Z (wide), inside = H/Y/slot.
              const c = effectivePassConcept;
              const isOutside = p.id === 'X' || p.id === 'Z';
              const toward = p.x < 360 ? 1 : -1; // +1 = break toward the middle from the left side
              let route: { label: string; d: string; target: { x: number; y: number } } | null = null;
              if (c.includes('STICK')) {
                route = isOutside
                  ? { label: 'Go / Clear (18 yds)', d: `M ${p.x} ${p.y} L ${p.x} 80`, target: { x: p.x, y: 80 } }
                  : p.id === 'Y' || p.id === 'H'
                  ? { label: 'Stick (6 yds sit)', d: `M ${p.x} ${p.y} L ${p.x} 190 L ${p.x + 6 * toward} 192`, target: { x: p.x + 6 * toward, y: 192 } }
                  : { label: 'Flat (2 yds)', d: `M ${p.x} ${p.y} L ${p.x - 70 * toward} 218`, target: { x: p.x - 70 * toward, y: 218 } };
              } else if (c.includes('SLANT')) {
                route = isOutside
                  ? { label: 'Slant (3 passos)', d: `M ${p.x} ${p.y} L ${p.x} 208 L ${p.x + 70 * toward} 175`, target: { x: p.x + 70 * toward, y: 175 } }
                  : { label: 'Flat (2 yds)', d: `M ${p.x} ${p.y} L ${p.x - 70 * toward} 218`, target: { x: p.x - 70 * toward, y: 218 } };
              } else if (c.includes('CURL')) {
                route = isOutside
                  ? { label: 'Curl (10-12 yds)', d: `M ${p.x} ${p.y} L ${p.x} 150 L ${p.x + 8 * toward} 158`, target: { x: p.x + 8 * toward, y: 158 } }
                  : { label: 'Flat (2 yds)', d: `M ${p.x} ${p.y} L ${p.x - 70 * toward} 218`, target: { x: p.x - 70 * toward, y: 218 } };
              } else if (c.includes('DRIVE') || c.includes('SHALLOW')) {
                route = p.id === 'H'
                  ? { label: 'Shallow Cross (2-5 yds)', d: `M ${p.x} ${p.y} L ${p.x + 15 * toward} 210 L ${360 + 140 * toward} 205`, target: { x: 360 + 140 * toward, y: 205 } }
                  : isOutside && p.x < 360 === (players.find(pl => pl.id === 'H')?.x ?? 360) < 360
                  ? { label: 'Dig (12 yds)', d: `M ${p.x} ${p.y} L ${p.x} 145 L ${360 + 60 * toward} 145`, target: { x: 360 + 60 * toward, y: 145 } }
                  : { label: 'Go / Clear (18 yds)', d: `M ${p.x} ${p.y} L ${p.x} 80`, target: { x: p.x, y: 80 } };
              } else if (c.includes('MILLS')) {
                route = isOutside
                  ? { label: 'Dig (15 yds)', d: `M ${p.x} ${p.y} L ${p.x} 130 L ${360 - 10 * toward} 130`, target: { x: 360 - 10 * toward, y: 130 } }
                  : { label: 'Post (12-15 yds)', d: `M ${p.x} ${p.y} L ${p.x} 150 L ${360} 80`, target: { x: 360, y: 80 } };
              } else if (c.includes('SCREEN') || c.includes('BUBBLE')) {
                route = isOutside
                  ? { label: 'Stalk Block', d: `M ${p.x} ${p.y} L ${p.x} 200`, target: { x: p.x, y: 200 } }
                  : { label: 'Bubble Screen', d: `M ${p.x} ${p.y} Q ${p.x - 25 * toward} 245 ${p.x - 45 * toward} 230`, target: { x: p.x - 45 * toward, y: 230 } };
              }
              // Unmodeled concept: draw nothing rather than fabricate generic routes.
              if (route) {
                list.push({
                  id: p.id,
                  type: 'PASS_ROUTE',
                  label: route.label,
                  pathD: route.d,
                  target: route.target,
                  color: '#38bdf8',
                  markerId: 'routeArrowCyan'
                });
              }
            }
          }
        }
      }

      // 3. Defesa
      if (p.side === 'DEFENSE') {
        if (p.unit === 'DL') {
          const isSimDrop = (pressureType === 'CREEPER' || pressureType === 'SIMULATED PRESSURE') &&
            (p.id === 'DE_W' || p.id === 'DE_R');
          if (isSimDrop) {
            const target = { x: p.x + (p.x < 360 ? -35 : 35), y: 185 };
            list.push({
              id: p.id,
              type: 'COVERAGE_DROP',
              label: 'Sim Drop (Flat)',
              pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
              target,
              color: '#c084fc',
              markerId: 'dropArrowPurple',
              strokeDash: '3 2'
            });
          } else {
            const rushTarget = { x: p.x + (p.x < 360 ? 25 : -25), y: 245 };
            list.push({
              id: p.id,
              type: 'PASS_RUSH',
              label: 'Pass Rush',
              pathD: `M ${p.x} ${p.y} L ${rushTarget.x} ${rushTarget.y}`,
              target: rushTarget,
              color: '#f43f5e',
              markerId: 'blitzArrowRose'
            });
          }
        } else if (p.unit === 'LB') {
          const isSimBlitz = (pressureType === 'CREEPER' || pressureType === 'SIMULATED PRESSURE') &&
            (p.id === 'SAM' || p.id === 'NCK');
          if (isSimBlitz) {
            const target = { x: 360, y: 245 };
            list.push({
              id: p.id,
              type: 'PASS_RUSH',
              label: 'Sim Pressure Blitz',
              pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
              target,
              color: '#f43f5e',
              markerId: 'blitzArrowRose'
            });
          } else {
            if (effectivePlayType === 'RUN') {
              const target = { x: p.x < 360 ? 330 : 390, y: 175 };
              list.push({
                id: p.id,
                type: 'RUN_PATH',
                label: 'Run Fit Plug',
                pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                target,
                color: '#f43f5e',
                markerId: 'blitzArrowRose'
              });
            } else {
              const target = { x: p.x, y: 145 };
              list.push({
                id: p.id,
                type: 'COVERAGE_DROP',
                label: 'Hook/Curl Zone',
                pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                target,
                color: '#c084fc',
                markerId: 'dropArrowPurple',
                strokeDash: '3 2'
              });
            }
          }
        } else if (p.unit === 'DB') {
          if (activeCoverage === 'COVER 3 SKY') {
            if (p.id === 'CB1' || p.id === 'CB2') {
              const target = { x: p.x, y: 75 };
              list.push({
                id: p.id,
                type: 'COVERAGE_DROP',
                label: 'Deep 1/3 Bail',
                pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                target,
                color: '#c084fc',
                markerId: 'dropArrowPurple',
                strokeDash: '3 2'
              });
            } else if (p.id === 'FS') {
              const target = { x: 360, y: 65 };
              list.push({
                id: p.id,
                type: 'COVERAGE_DROP',
                label: 'Post Safety 1/3',
                pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                target,
                color: '#c084fc',
                markerId: 'dropArrowPurple',
                strokeDash: '3 2'
              });
            } else if (p.id === 'SS') {
              const target = { x: 510, y: 170 };
              list.push({
                id: p.id,
                type: 'COVERAGE_DROP',
                label: 'Sky Roll Curl/Flat',
                pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                target,
                color: '#c084fc',
                markerId: 'dropArrowPurple',
                strokeDash: '3 2'
              });
            }
          } else if (activeCoverage === 'COVER 2') {
            if (p.id === 'FS' || p.id === 'SS') {
              const target = { x: p.x < 360 ? 220 : 500, y: 75 };
              list.push({
                id: p.id,
                type: 'COVERAGE_DROP',
                label: 'Deep 1/2 Safety',
                pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                target,
                color: '#c084fc',
                markerId: 'dropArrowPurple',
                strokeDash: '3 2'
              });
            } else {
              const target = { x: p.x, y: 190 };
              list.push({
                id: p.id,
                type: 'COVERAGE_DROP',
                label: 'Squat Hard Flat',
                pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
                target,
                color: '#c084fc',
                markerId: 'dropArrowPurple',
                strokeDash: '3 2'
              });
            }
          } else if (activeCoverage !== 'UNKNOWN') {
            const target = { x: p.x, y: p.y - 45 };
            list.push({
              id: p.id,
              type: 'COVERAGE_DROP',
              label: `${activeCoverage} Drop`,
              pathD: `M ${p.x} ${p.y} L ${target.x} ${target.y}`,
              target,
              color: '#c084fc',
              markerId: 'dropArrowPurple',
              strokeDash: '3 2'
            });
          }
        }
      }
    });

        // Ajuste dinâmico das trajetórias caso o coach tenha customizado posições ou alvos
    return list.map(traj => {
      const customPos = customPositions[traj.id];
      const customTgt = customRoutes[traj.id];
      if (!customPos && !customTgt) return traj;

      const player = players.find(p => p.id === traj.id);
      const startX = customPos ? customPos.x : (player?.x ?? 360);
      const startY = customPos ? customPos.y : (player?.y ?? 226);
      const targetPos = customTgt ?? traj.target;

      let pathD = traj.pathD;
      if (traj.type === 'PASS_ROUTE') {
        if (Math.abs(targetPos.x - startX) > 25) {
          const cutY = (startY + targetPos.y) / 2;
          pathD = `M ${startX} ${startY} L ${startX} ${cutY} L ${targetPos.x} ${targetPos.y}`;
        } else {
          pathD = `M ${startX} ${startY} L ${targetPos.x} ${targetPos.y}`;
        }
      } else if (traj.type === 'RUN_PATH') {
        pathD = `M ${startX} ${startY} Q ${(startX + targetPos.x) / 2} ${startY - 15} ${targetPos.x} ${targetPos.y}`;
      } else {
        pathD = `M ${startX} ${startY} L ${targetPos.x} ${targetPos.y}`;
      }

      return {
        ...traj,
        target: targetPos,
        pathD
      };
    });
  }, [players, effectivePlayType, effectiveRunFamily, effectivePassConcept, activeFront, activeCoverage, pressureType, effectiveStrength, customPositions, customRoutes, offenseUnread]);

    // Função que resolve a coordenada visual de cada atleta conforme a fase temporal ou modo designer
  const getPlayerRenderPos = (p: TacticalPlayer) => {
    const basePos = customPositions[p.id] ? customPositions[p.id] : { x: p.x, y: p.y };

    if (isDesignerMode) {
      return basePos;
    }

    const traj = trajectories.find(t => t.id === p.id);
    if (!traj) return basePos;

    // Se a sincronização do vídeo estiver ativa, interpola suavemente em tempo real
    if (syncState.isActive) {
      if (syncState.phase === 'PRE_SNAP') {
        if (p.inMotion) {
          const isLeft = effectiveStrength === 'LEFT';
          const motionStart = isLeft ? { x: 535, y: 236 } : { x: 185, y: 236 };
          const prog = syncState.motionProgress;
          return {
            x: Math.round(motionStart.x + (basePos.x - motionStart.x) * prog),
            y: Math.round(motionStart.y + (basePos.y - motionStart.y) * prog)
          };
        }
        return basePos;
      }

      if (syncState.phase === 'AT_SNAP') {
        return basePos;
      }

      // POST_SNAP: Interpolação suave da rota/bloqueio/drop conforme o vídeo avança
      const prog = syncState.routeProgress;
      return {
        x: Math.round(basePos.x + (traj.target.x - basePos.x) * prog),
        y: Math.round(basePos.y + (traj.target.y - basePos.y) * prog)
      };
    }

    // Modo manual sem sync de vídeo
    if (temporalPhase === 'PRE_SNAP') {
      if (p.inMotion) {
        const isLeft = effectiveStrength === 'LEFT';
        return isLeft ? { x: 535, y: 236 } : { x: 185, y: 236 };
      }
      return basePos;
    }
    if (temporalPhase === 'AT_SNAP') {
      return basePos;
    }
    // POST_SNAP
    return { x: traj.target.x, y: traj.target.y };
  };


  // -------------------------------------------------------------
  // OPÇÃO 3: ANÁLISE DE CONFLITO DEFENSIVO & ZONAS DE VULNERABILIDADE
  // -------------------------------------------------------------
  const conflictAnalysis = useMemo(() => {
    const cov = String(activeCoverage || '').toUpperCase();
    const isTrips = effectiveGeometry === 'TRIPS' || effectiveGeometry === 'TREY' || effectiveGeometry === 'BUNCH' || effectiveGeometry === 'STACK';
    const isLeft = effectiveStrength === 'LEFT';
    // the apex defender is the SAM only when the field has one (a nickel look has the nickel there)
    const apexId = players.some(p => p.id === 'SAM') ? 'SAM' : players.some(p => p.id === 'NCK') ? 'NCK' : 'SAM';

    if (cov.includes('COVER 3') || cov.includes('SKY')) {
      const defenderId = isLeft ? 'SAM' : 'SS';
      return {
        conflictedDefenderId: defenderId,
        defenderLabel: isLeft ? 'SAM (Apex/Curl-Flat)' : 'SS (Sky Roll / Apex)',
        conflictName: 'Apex / Curl-Flat vs Seam / Out Conflict',
        coverageType: 'COVER 3 SKY',
        coachingRead: isTrips
          ? tr('Em 3x1 Trips, o Apex defender está dividido entre fechar a corrida/bubble screen do recebedor #2 e respeitar o Seam vertical do #3.')
          : tr('Apex defender em conflito espacial entre a contenção externa na corrida e a cobertura da janela intermediária de passe.'),
        voids: [
          { name: tr('Seam Void (Lado Forte)'), x: isLeft ? 220 : 500, y: 115, rx: 45, ry: 24, label: tr('SEAM VULNERÁVEL') },
          { name: 'Honey Hole / Sideline', x: isLeft ? 85 : 635, y: 145, rx: 38, ry: 20, label: 'OUT-CUT VOID' }
        ]
      };
    }

    if (cov.includes('COVER 2') || cov.includes('TAMPA')) {
      const defenderId = isLeft ? 'CB1' : 'CB2';
      return {
        conflictedDefenderId: defenderId,
        defenderLabel: isLeft ? 'CB1 (Squat Flat)' : 'CB2 (Squat Flat)',
        conflictName: 'High-Low Stretch (Smash / Flood Conflict)',
        coverageType: 'COVER 2',
        coachingRead: tr('O Cornerback em hard flat fica em conflito vertical (High-Low): se avançar no Hitch/Flat curto, cede o Corner route no Honey Hole na sideline antes do Safety chegar.'),
        voids: [
          { name: 'Honey Hole Sideline (15-18 yds)', x: isLeft ? 95 : 625, y: 125, rx: 42, ry: 22, label: 'HONEY HOLE (15-18 YDS)' },
          { name: 'Middle Hole / Deep Hole', x: 360, y: 115, rx: 50, ry: 24, label: 'POST HOLE' }
        ]
      };
    }

    if (cov.includes('COVER 4') || cov.includes('QUARTERS') || cov.includes('PALMS')) {
      return {
        conflictedDefenderId: apexId,
        defenderLabel: apexId + ' / Apex Defender',
        conflictName: 'Quarters Run-Pass Conflict (Palms / 2-Read)',
        coverageType: 'COVER 4',
        coachingRead: tr('Em Quarters, os safeties têm leitura de corrida pelo tackle. O Apex defender fica estressado na flat imediata, cedendo espaço livre no perímetro para passes rápidos.'),
        voids: [
          { name: tr('Quick Flat Perímetro'), x: isLeft ? 120 : 600, y: 185, rx: 45, ry: 18, label: tr('FLAT VAZIO') },
          { name: 'Between Safeties Mid-Hole', x: 360, y: 135, rx: 45, ry: 22, label: tr('DIG / INTERMEDIÁRIO') }
        ]
      };
    }

    if (cov.includes('COVER 1') || cov.includes('MAN')) {
      return {
        conflictedDefenderId: 'FS',
        defenderLabel: 'FS (Post Safety)',
        conflictName: 'Single-High Isolation Conflict',
        coverageType: 'COVER 1 MAN',
        coachingRead: tr('Em Cover 1 Man, todos os recebedores estão no mano-a-mano. O Free Safety é o único em zona central e pode ser fixado com rotas cruzadas em direções opostas (Mesh/Dagger).'),
        voids: [
          { name: tr('Isolamento Boundary'), x: isLeft ? 625 : 95, y: 120, rx: 40, ry: 25, label: '1-ON-1 ISOLATION' }
        ]
      };
    }

    if (cov.includes('COVER 0') || cov.includes('BLITZ')) {
      return {
        conflictedDefenderId: 'CB1',
        defenderLabel: tr('Secundária em Mano-a-Mano sem Safety'),
        conflictName: 'Zero-Safety All-Out Pressure',
        coverageType: 'COVER 0',
        coachingRead: tr('Sem nenhum safety profundo de ajuda. Qualquer rota rápida de desmarcar (Slant, Fade, Wheel) cria oportunidade de touchdown se a bola sair em menos de 2.0 segundos.'),
        voids: [
          { name: tr('Deep Middle Void (Sem Safety)'), x: 360, y: 80, rx: 120, ry: 40, label: 'ZERO SAFETY ZONE' }
        ]
      };
    }

    return {
      conflictedDefenderId: apexId,
      defenderLabel: apexId + ' (Apex Defender)',
      conflictName: 'Apex Overhang Conflict',
      coverageType: activeCoverage,
      coachingRead: tr('Defensor overhang responsável por balancear a contenção externa e a cobertura da primeira janela de passe.'),
      voids: [
        { name: 'Perimeter Soft Spot', x: 500, y: 150, rx: 45, ry: 22, label: 'SOFT SPOT' }
      ]
    };
  }, [activeCoverage, effectiveStrength, effectiveGeometry, tr, players]);

  // Contagem de defensores no box
  const computedBoxCount = useMemo(() => {
    return players.filter(p => p.side === 'DEFENSE' && p.x >= 230 && p.x <= 520 && p.y >= 140 && p.y <= 210).length;
  }, [players]);

  const displayBoxCount = aiBoxCount ?? computedBoxCount;

  // =============================================================
  // MOTOR DA MATRIZ DE GAPS & VANTAGEM DE BLOQUEIO (OPÇÃO 4)
  // =============================================================
  const gapMatrixAnalysis = useMemo<BoxAdvantageAnalysis>(() => {
    const isLeft = effectiveStrength === 'LEFT';

    // 1. Contagem de bloqueadores ofensivos na caixa (Hat-on-a-Hat)
    let offenseBlockers = 5; // 5 OLs (LT, LG, C, RG, RT)
    if (effectiveGeometry === 'ACE' || effectiveGeometry === 'HEAVY') {
      offenseBlockers += 2; // 2 TEs acoplados na linha
    } else if (effectiveGeometry === 'TREY' || effectiveGeometry === 'SLOT') {
      offenseBlockers += 1; // 1 TE acoplado
    }
    if (effectiveBackfield === 'DIAMOND') {
      offenseBlockers += 2; // 2 Lead Fullbacks
    } else if (effectiveBackfield === 'UNDER_CENTER' && (selectedPreset === 'I_FORM_PRO' || String(formation || '').includes('I-FORM'))) {
      offenseBlockers += 1; // 1 Lead Fullback
    }

    const defenseDefenders = displayBoxCount;
    const boxRatio = offenseBlockers - defenseDefenders;

    let boxStatus: 'LIGHT_BOX' | 'NEUTRAL_BOX' | 'LOADED_BOX' = 'NEUTRAL_BOX';
    let statusBadge = tr('Hat-on-a-Hat (0) — Box Neutro Equilibrado');
    if (boxRatio > 0) {
      boxStatus = 'LIGHT_BOX';
      statusBadge = fill(tr('Light Box (+{n} Bloqueador) — Corrida Altamente Favorável'), { n: boxRatio });
    } else if (boxRatio < 0) {
      boxStatus = 'LOADED_BOX';
      statusBadge = fill(tr('Loaded Box ({n} Bloqueador) — Desvantagem Numérica / Alerta RPO'), { n: boxRatio });
    }

    // 2. Mapeamento dos 8 Gaps táticos baseados no Front defensivo e Lado de Força
    const gaps: GapTelemetry[] = [
      {
        id: 'D_L',
        label: 'D-L',
        name: tr('D-Gap Esquerdo'),
        x: 240,
        assignedBlockers: isLeft && (effectiveGeometry === 'TREY' || effectiveGeometry === 'SLOT' || effectiveGeometry === 'ACE') ? ['TE (Y)'] : ['WR Crack/Stalk'],
        assignedDefender: activeFront === 'UNDER'
          ? (isLeft ? { id: 'SAM', position: 'SAM', label: 'SAM', technique: 'Sam Edge Force (Line)', x: 220, y: 194 } : undefined)
          : activeFront === 'TITE'
          ? { id: 'EDGE_L', position: 'ED', label: 'EDGE-L', technique: '9-Tech Edge Rusher', x: 250, y: 188 }
          : (isLeft ? { id: 'NCK', position: 'NCK', label: 'NCK', technique: 'Apex / Force Defender', x: 185, y: 180 } : undefined),
        advantageScore: activeFront === 'TITE' ? +1 : (isLeft ? 0 : +1),
        status: activeFront === 'TITE' ? 'OFFENSE_ADVANTAGE' : (isLeft ? 'NEUTRAL_BALANCED' : 'OFFENSE_ADVANTAGE'),
        color: activeFront === 'TITE' ? '#10b981' : (isLeft ? '#f59e0b' : '#10b981'),
        recommendedRun: isLeft ? 'Outside Zone / Pin & Pull' : 'Naked Bootleg / Reverse',
        coachingKey: isLeft ? tr('Ataque o perímetro com bloqueio de alcance no apex.') : tr('Backside limpo; excelente para leitura de QB keeper.')
      },
      {
        id: 'C_L',
        label: 'C-L',
        name: tr('C-Gap Esquerdo'),
        x: 270,
        assignedBlockers: ['LT', ...(isLeft && (effectiveGeometry === 'TREY' || effectiveGeometry === 'ACE') ? ['TE (Y)'] : [])],
        assignedDefender: activeFront === 'UNDER'
          ? (isLeft ? { id: 'DE_S', position: '5T', label: '5T-DE', technique: '5-Tech Big End (Strong)', x: 250, y: 194 } : { id: 'DE_W', position: 'DE', label: 'W-DE', technique: '5-Tech Weak End', x: 260, y: 194 })
          : activeFront === 'TITE'
          ? { id: 'EDGE_L', position: 'ED', label: 'EDGE-L', technique: 'C-Gap Spill', x: 250, y: 188 }
          : (isLeft ? { id: 'DE_S', position: 'DE', label: 'S-DE', technique: '6/7-Tech Edge Setter', x: 250, y: 194 } : { id: 'DE_W', position: 'DE', label: 'W-DE', technique: '5-Tech Weak End', x: 265, y: 194 }),
        advantageScore: activeFront === 'TITE' ? +1 : 0,
        status: activeFront === 'TITE' ? 'OFFENSE_ADVANTAGE' : 'NEUTRAL_BALANCED',
        color: activeFront === 'TITE' ? '#10b981' : '#f59e0b',
        recommendedRun: activeFront === 'TITE' ? 'Outside Zone Stretch' : (isLeft ? 'Power G (Pull RG)' : 'Split Zone (TE Kickout)'),
        coachingKey: activeFront === 'TITE' ? tr('Tite fecha o miolo: escape para a borda no C-gap com vantagem!') : tr('Kickout físico no DE para abrir o corredor off-tackle.')
      },
      {
        id: 'B_L',
        label: 'B-L',
        name: tr('B-Gap Esquerdo'),
        x: 306,
        assignedBlockers: ['LT', 'LG'],
        assignedDefender: activeFront === 'OVER'
          ? (isLeft
            ? { id: 'DT_3', position: '3T', label: '3T-DT', technique: '3-Tech Under Tackle (Penetrator)', x: 306, y: 194 }
            : { id: 'WILL', position: 'WILL', label: 'WLB', technique: 'Will LB Stack / Scrape', x: 320, y: 164 })
          : activeFront === 'UNDER'
          ? (isLeft
            ? { id: 'WILL', position: 'WILL', label: 'WLB', technique: 'Will LB Stack', x: 320, y: 164 }
            : { id: 'DT_3', position: '3T', label: '3T-DT', technique: '3-Tech Under Tackle', x: 306, y: 194 })
          : { id: 'DT_L', position: '4i', label: '4i-DT', technique: '4i-Tech Inside Tackle', x: 310, y: 194 },
        advantageScore: (activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft) || activeFront === 'TITE' ? -1 : +1,
        status: ((activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft) || activeFront === 'TITE') ? 'DEFENSE_OVERLOAD' : 'OFFENSE_ADVANTAGE',
        color: ((activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft) || activeFront === 'TITE') ? '#ef4444' : '#10b981',
        recommendedRun: ((activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft)) ? 'Trap / Wham no 3T' : 'Inside Zone B-Gap (Cutback)',
        coachingKey: ((activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft))
          ? tr('ALERTA DE PENETRAÇÃO: 3-Tech penetrador perigoso. Evite bater direto; use Guard Trap oposto.')
          : tr('B-GAP ABERTO: Sem DT no B-gap! LG sobe livre no Will LB. Ponto ideal de corrida.')
      },
      {
        id: 'A_L',
        label: 'A-L',
        name: tr('A-Gap Esquerdo'),
        x: 342,
        assignedBlockers: ['LG', 'C'],
        assignedDefender: activeFront === 'OVER'
          ? (isLeft
            ? { id: 'MIKE', position: 'MIKE', label: 'MLB', technique: 'Mike LB Stack / A-Gap Flow', x: 335, y: 164 }
            : { id: 'NT_1', position: '1T', label: '1T-NT', technique: '1-Tech Shade Nose', x: 342, y: 194 })
          : activeFront === 'UNDER'
          ? (isLeft
            ? { id: 'NT_1', position: '1T', label: '1T-NT', technique: '1-Tech Strong Shade', x: 342, y: 194 }
            : { id: 'MIKE', position: 'MIKE', label: 'MLB', technique: 'Mike LB A-Gap Fit', x: 342, y: 164 })
          : { id: 'NT', position: '0T', label: 'NT', technique: '0-Tech Nose (Two-Gap)', x: 360, y: 194 },
        advantageScore: (activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft) ? +1 : 0,
        status: (activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft) ? 'OFFENSE_ADVANTAGE' : 'NEUTRAL_BALANCED',
        color: (activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft) ? '#10b981' : '#f59e0b',
        recommendedRun: (activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft) ? 'Inside Zone A-Gap / Iso' : 'Duo (Double Team C+LG)',
        coachingKey: (activeFront === 'OVER' && isLeft) || (activeFront === 'UNDER' && !isLeft)
          ? tr('A-GAP LIVRE DE DL: O Mike LB alinha a 5 jardas. Center e LG dobram e sobem com facilidade.')
          : tr('1-Tech ocupa o A-gap: exige double team vigoroso entre Center e Guard.')
      },
      {
        id: 'A_R',
        label: 'A-R',
        name: tr('A-Gap Direito'),
        x: 378,
        assignedBlockers: ['C', 'RG'],
        assignedDefender: activeFront === 'OVER'
          ? (isLeft
            ? { id: 'NT_1', position: '1T', label: '1T-NT', technique: '1-Tech Shade Nose', x: 378, y: 194 }
            : { id: 'MIKE', position: 'MIKE', label: 'MLB', technique: 'Mike LB Stack / A-Gap Flow', x: 380, y: 164 })
          : activeFront === 'UNDER'
          ? (isLeft
            ? { id: 'MIKE', position: 'MIKE', label: 'MLB', technique: 'Mike LB A-Gap Fit', x: 380, y: 164 }
            : { id: 'NT_1', position: '1T', label: '1T-NT', technique: '1-Tech Strong Shade', x: 378, y: 194 })
          : { id: 'NT', position: '0T', label: 'NT', technique: '0-Tech Nose (Two-Gap)', x: 360, y: 194 },
        advantageScore: (!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER') ? +1 : 0,
        status: (!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER') ? 'OFFENSE_ADVANTAGE' : 'NEUTRAL_BALANCED',
        color: (!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER') ? '#10b981' : '#f59e0b',
        recommendedRun: (!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER') ? 'Inside Zone A-Gap / Iso' : 'Duo (Double Team C+RG)',
        coachingKey: (!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER')
          ? tr('A-GAP DIREITO DESIMPEDIDO: Center e RG sobem limpos ao segundo nível no Mike LB.')
          : tr('Nose Tackle alinhado em shade: bloqueio duplo no miolo para mover o ponto zero.')
      },
      {
        id: 'B_R',
        label: 'B-R',
        name: tr('B-Gap Direito'),
        x: 414,
        assignedBlockers: ['RG', 'RT'],
        assignedDefender: activeFront === 'OVER'
          ? (isLeft
            ? { id: 'WILL', position: 'WILL', label: 'WLB', technique: 'Will LB Stack / Scrape', x: 385, y: 164 }
            : { id: 'DT_3', position: '3T', label: '3T-DT', technique: '3-Tech Under Tackle (Penetrator)', x: 414, y: 194 })
          : activeFront === 'UNDER'
          ? (isLeft
            ? { id: 'DT_3', position: '3T', label: '3T-DT', technique: '3-Tech Under Tackle', x: 414, y: 194 }
            : { id: 'WILL', position: 'WILL', label: 'WLB', technique: 'Will LB Stack', x: 395, y: 164 })
          : { id: 'DT_R', position: '4i', label: '4i-DT', technique: '4i-Tech Inside Tackle', x: 410, y: 194 },
        advantageScore: (!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER') || activeFront === 'TITE' ? -1 : +1,
        status: ((!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER') || activeFront === 'TITE') ? 'DEFENSE_OVERLOAD' : 'OFFENSE_ADVANTAGE',
        color: ((!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER') || activeFront === 'TITE') ? '#ef4444' : '#10b981',
        recommendedRun: ((!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER')) ? 'Trap / Wham no 3T' : 'Inside Zone B-Gap (Cutback)',
        coachingKey: ((!isLeft && activeFront === 'OVER') || (isLeft && activeFront === 'UNDER'))
          ? tr('ALERTA DE PENETRAÇÃO: 3-Tech penetrador agressivo no B-gap forte. Use Trap ou Outside Bounce.')
          : tr('B-GAP DIREITO ABERTO: RG e RT selam facilmente; ausência de 3-Tech no lado fraco.')
      },
      {
        id: 'C_R',
        label: 'C-R',
        name: tr('C-Gap Direito'),
        x: 450,
        assignedBlockers: ['RT', ...(!isLeft && (effectiveGeometry === 'TREY' || effectiveGeometry === 'ACE') ? ['TE (Y)'] : [])],
        assignedDefender: activeFront === 'UNDER'
          ? (isLeft ? { id: 'DE_W', position: 'DE', label: 'W-DE', technique: '5-Tech Weak End', x: 490, y: 194 } : { id: 'DE_S', position: '5T', label: '5T-DE', technique: '5-Tech Strong End', x: 450, y: 194 })
          : activeFront === 'TITE'
          ? { id: 'EDGE_R', position: 'SAM', label: 'EDGE-R', technique: 'C-Gap Spill', x: 495, y: 188 }
          : (isLeft ? { id: 'DE_W', position: 'DE', label: 'W-DE', technique: '5-Tech Weak End', x: 455, y: 194 } : { id: 'DE_S', position: 'DE', label: 'S-DE', technique: '6/7-Tech Edge Setter', x: 490, y: 194 }),
        advantageScore: activeFront === 'TITE' ? +1 : 0,
        status: activeFront === 'TITE' ? 'OFFENSE_ADVANTAGE' : 'NEUTRAL_BALANCED',
        color: activeFront === 'TITE' ? '#10b981' : '#f59e0b',
        recommendedRun: activeFront === 'TITE' ? 'Outside Zone Stretch' : (!isLeft ? 'Power G (Pull LG)' : 'Split Zone (TE Kickout)'),
        coachingKey: activeFront === 'TITE' ? tr('Tite fecha o miolo: escape pelo C-gap com Outside Zone!') : tr('Controle do Strong End com bloqueio de RT + TE acoplado.')
      },
      {
        id: 'D_R',
        label: 'D-R',
        name: tr('D-Gap Direito'),
        x: 480,
        assignedBlockers: !isLeft && (effectiveGeometry === 'TREY' || effectiveGeometry === 'SLOT' || effectiveGeometry === 'ACE') ? ['TE (Y)'] : ['WR Crack/Stalk'],
        assignedDefender: activeFront === 'UNDER'
          ? (!isLeft ? { id: 'SAM', position: 'SAM', label: 'SAM', technique: 'Sam Edge Force (Line)', x: 495, y: 194 } : undefined)
          : activeFront === 'TITE'
          ? { id: 'EDGE_R', position: 'SAM', label: 'EDGE-R', technique: '7-Tech Edge Setter', x: 495, y: 188 }
          : (!isLeft ? { id: 'NCK', position: 'NCK', label: 'NCK', technique: 'Apex / Force Defender', x: 535, y: 180 } : undefined),
        advantageScore: activeFront === 'TITE' ? +1 : (!isLeft ? 0 : +1),
        status: activeFront === 'TITE' ? 'OFFENSE_ADVANTAGE' : (!isLeft ? 'NEUTRAL_BALANCED' : 'OFFENSE_ADVANTAGE'),
        color: activeFront === 'TITE' ? '#10b981' : (!isLeft ? '#f59e0b' : '#10b981'),
        recommendedRun: !isLeft ? 'Outside Zone / Toss' : 'Naked Bootleg / Reverse',
        coachingKey: !isLeft ? tr('Ataque o perímetro com bloqueio no apex defender.') : tr('Backside livre para rolamento do quarterback.')
      }
    ];

    // Identificação do melhor gap de corrida e do gap mais protegido
    const bestAlley = [...gaps].sort((a, b) => b.advantageScore - a.advantageScore)[0];
    const worstAlley = [...gaps].sort((a, b) => a.advantageScore - b.advantageScore)[0];

    const overallAdvice = boxRatio > 0
      ? fill(tr('VANTAGEM NUMÉRICA NO BOX: A defesa cedeu uma caixa leve com apenas {defenders} homens contra {blockers} bloqueadores ofensivos. Ataque imediatamente o {gap} ({label}) com {run}.'), { defenders: defenseDefenders, blockers: offenseBlockers, gap: bestAlley.name, label: bestAlley.label, run: tr(bestAlley.recommendedRun) })
      : boxRatio === 0
      ? fill(tr('BOX EQUILIBRADO (HAT-ON-A-HAT): Combate mano-a-mano de {blockers} x {defenders}. Explore a técnica favorável no {gap} ({label}) e evite penetração no {worst}.'), { blockers: offenseBlockers, defenders: defenseDefenders, gap: bestAlley.name, label: bestAlley.label, worst: worstAlley.name })
      : fill(tr('CAIXA CARREGADA (LOADED BOX): Defesa posicionou {defenders} defensores contra {blockers} bloqueadores. Priorize passes rápidos RPO ou ataque o perímetro no {gap}.'), { defenders: defenseDefenders, blockers: offenseBlockers, gap: bestAlley.name });

    return {
      offenseBlockers,
      defenseDefenders,
      boxRatio,
      status: boxStatus,
      statusBadge,
      bestAlley,
      worstAlley,
      gaps,
      overallAdvice
    };
  }, [effectiveStrength, activeFront, effectiveGeometry, effectiveBackfield, displayBoxCount, selectedPreset, formation, tr]);

  // Which gaps the DRAWN defense occupies (so a Tagger reading shows); the card below still reasons from the front and the strength.
  const gapOccupancy = useMemo(() => readGapOccupancy(players), [players]);

  // A layer that is on but has nothing to draw says why, instead of leaving the field unchanged.
  const layerNotes = useMemo(() => {
    const notes: string[] = [];
    const c = String(activeCoverage || '').toUpperCase();
    const zonesDrawn = ['COVER 0', 'COVER 1', 'COVER 2', 'COVER 3', 'COVER 4', 'TAMPA', 'QUARTERS', 'MAN', 'BLITZ'].some((k) => c.includes(k));
    if (showCoverageZones && !zonesDrawn) {
      notes.push(c === 'UNKNOWN' ? tr('Zonas: cobertura UNKNOWN; nenhuma zona pode ser desenhada') : tr('Zonas: esta cobertura ainda não tem desenho no campinho'));
    }
    if (showTrajectories && !autoCounterActive && !isDesignerMode && trajectories.every((t) => t.type === 'PRE_SNAP_MOTION')) {
      notes.push(tr('Rotas: conceito UNKNOWN; nenhuma rota observada pode ser desenhada'));
    } else if (showTrajectories && !autoCounterActive && !isDesignerMode && effectiveTemporalPhase === 'PRE_SNAP' && trajectories.length > 0) {
      notes.push(tr('Rotas: aparecem em "No snap" e "Pós-snap"'));
    }
    return notes;
  }, [activeCoverage, showCoverageZones, showTrajectories, autoCounterActive, isDesignerMode, trajectories, effectiveTemporalPhase, tr]);

  if (coachLayout && !illustrative && fieldView === 'MARKED') {
    return <CoachMarkedField2D layout={coachLayout} title={title} snapId={snapId} className={className} onShowModel={() => setFieldView('MODEL')} />;
  }

  return (
    <div
      className={`relative rounded-xl border border-slate-800 bg-slate-950/95 overflow-hidden shadow-2xl transition-all ${
        isExpanded ? 'fixed inset-4 z-50 flex flex-col bg-slate-950 p-4' : 'w-full'
      } ${className}`}
      aria-label={tr('Campinho Tático 2D e Estruturas de Jogo')}
    >
      {/* ========================================================= */}
      {/* HEADER INTEGRADO COM A LEGENDA DO VÍDEO & IA              */}
      {/* ========================================================= */}
      <div className="flex flex-col gap-2.5 border-b border-slate-800/80 bg-slate-900/60 p-3 sm:p-4 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Título & Badge Identificador */}
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
              <Compass className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  {title || tr('Campinho Tático 2D — Estrutura Pré-Snap')}
                </h3>
                {snapId && (
                  <span className="rounded bg-cyan-500/10 border border-cyan-500/30 px-1.5 py-0.5 text-xs font-semibold text-cyan-300">
                    Snap {snapId}
                  </span>
                )}
                <span className="rounded bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 text-xs font-semibold text-emerald-400">
                  {selectedPreset !== 'AUTO_AI' ? tr('Simulação Manual') : illustrative ? tr('Exemplo ilustrativo (sem dados)') : tr('Rótulos da IA e da revisão')}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {subtitle || tr('Alinhamento verificado no T=0 a partir da visão computacional e auditado pelo modelo')}
              </p>
            </div>
          </div>

          {/* Controles de Visualização Rápidos */}
          <div className="flex items-center gap-2">
            {!temporalTrackingEnabled && (
              <button
                type="button"
                onClick={() => setShowCoverageZones(!showCoverageZones)}
                className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-semibold transition ${
                  showCoverageZones
                    ? 'border-purple-500/40 bg-purple-950/40 text-purple-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
                title={tr('Exibir ou ocultar zonas de cobertura defensiva')}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{tr('Zonas de Cobertura')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 px-2 text-xs sm:min-h-10 sm:min-w-10 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
              title={isExpanded ? tr('Minimizar campinho') : tr('Expandir campinho em tela cheia')}
            >
              {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* ----------------------------------------------------------------- */}
        {/* LEGENDA PRINCIPAL (Ataque Base vs Defesa Base)                     */}
        {/* Desenhada para ser ultra-legível, moderna e sem poluir a UX/UI     */}
        {/* ----------------------------------------------------------------- */}
        {snapId && selectedPreset === 'AUTO_AI' && (
          <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-2 text-xs text-amber-200">
            {offenseUnread
              ? (listedOffense.spots.length > 0
                ? fill(tr('Formação do ataque não lida neste lance: o campo não desenha um modelo. Mostra só os {n} jogadores que a IA listou, em posição aproximada (hipótese da IA, não medida no vídeo); {m} sem lado definido ficaram de fora.'), { n: listedOffense.spots.length, m: listedOffense.skipped })
                : tr('Formação do ataque não lida neste lance e sem lista de jogadores: o campo não desenha o ataque.'))
              : formation && formation !== 'UNKNOWN'
              ? tr('Esquema ilustrativo: as posições no campo são um modelo gerado a partir do rótulo de formação, não posições medidas no vídeo.')
              : tr('Formação não identificada neste lance: o campo mostra apenas um modelo genérico, que não reflete o vídeo.')}
            {coachLayout && !illustrative && (
              <button type="button" onClick={() => setFieldView('MARKED')} className="ml-2 rounded border border-amber-500/50 px-2 py-0.5 font-semibold text-amber-100 hover:bg-amber-900/40">
                {tr('Ver posições marcadas pelo treinador')}
              </button>
            )}
          </div>
        )}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
          {/* Card Legenda Ataque */}
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-cyan-500/20 bg-gradient-to-r from-cyan-950/30 to-slate-900/60 p-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-3 w-3 items-center justify-center rounded-full bg-cyan-400 ring-4 ring-cyan-400/20" />
              <div>
                <span className="text-xs font-bold uppercase tracking-wide text-cyan-400">
                  {snapId ? tr('Formação do Lance (rótulo da IA)') : tr('Formação Base Ofensiva')}
                </span>
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                  <span>
                    {formation && formation !== 'UNKNOWN' ? formation : offenseUnread ? tr('Sem leitura da formação') : `${baseOffensivePersonnel} ${effectiveGeometry} ${effectiveStrength}`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-xs text-slate-400">
                  <span className="rounded bg-slate-800/80 px-1.5 py-0.2 text-cyan-300">
                    {baseOffensivePersonnel || '11P'}
                  </span>
                  <span>• {effectiveBackfield}</span>
                  <span>{tr('• Força:')} <strong className="text-white">{effectiveStrength}</strong></span>
                  {motion && motion !== 'NONE' && motion !== 'UNKNOWN' && (
                    <span className="text-amber-400 font-semibold">{fill(tr('• Movimento: {motion}'), { motion })}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Seletor de Formação / Simulação */}
            <select
              aria-label={tr('Selecionar formação ou simulação')}
              value={selectedPreset}
              onChange={(e) => setSelectedPreset(e.target.value as FormationPreset)}
              className="rounded border border-cyan-900/50 bg-slate-950 px-2 py-1 text-xs font-bold text-cyan-300 focus:outline-none focus:border-cyan-400"
            >
              <option value="AUTO_AI">{illustrative ? tr('Exemplo (sem dados)') : tr('Auto (Vídeo / IA)')}</option>
              <option value="TRIPS_RIGHT">11P Trips Right</option>
              <option value="TRIPS_LEFT">11P Trips Left</option>
              <option value="DOUBLES_2X2">11P 2x2 Doubles</option>
              <option value="BUNCH_RIGHT">11P Bunch Right</option>
              <option value="BUNCH_LEFT">11P Bunch Left</option>
              <option value="STACK_RIGHT">11P Stack Right</option>
              <option value="EMPTY_3X2">10P Empty (3x2)</option>
              <option value="HEAVY_ACE">12P Heavy Ace</option>
            </select>
          </div>

          {/* Card Legenda Defesa */}
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-rose-500/20 bg-gradient-to-r from-rose-950/30 to-slate-900/60 p-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-3 w-3 items-center justify-center rounded-full bg-rose-500 ring-4 ring-rose-500/20" />
              <div>
                <span className="text-xs font-bold uppercase tracking-wide text-rose-400">
                  {snapId ? tr('Defesa do Lance (Vídeo & IA)') : tr('Formação Base Defensiva')}
                </span>
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                  <span>
                    {baseDefensivePersonnel || '4-2-5 NICKEL'} • {activeFront} Front
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-xs text-slate-400">
                  <span className="rounded bg-purple-950/60 border border-purple-500/30 px-1.5 py-0.2 text-purple-300">
                    {activeCoverage}
                  </span>
                  <span className="rounded bg-rose-950/60 border border-rose-500/30 px-1.5 py-0.2 text-rose-300">
                    {fill(tr('Box: {count} Homens'), { count: displayBoxCount })}
                  </span>
                  {threeTechSideRead(players) && (
                    <span className="text-slate-400">
                      • 3-Tech: <strong className="text-white">{threeTechSideRead(players)} B-Gap</strong>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Status Indicador de Alinhamento */}
            <div className="text-right">
              <span className="text-xs uppercase tracking-wider text-slate-500 block">Status Front</span>
              <span className="text-xs font-bold text-emerald-400">{tr('Auditado T=0')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* BARRA DA FASE 2: TRACKING TEMPORAL & LINHA DO TEMPO       */}
      {/* Três grupos: Reprodução, Camadas (liga/desliga) e Ferramentas */}
      {/* ========================================================= */}
      {temporalTrackingEnabled && (
        <div className="flex flex-col gap-3 border-b border-slate-800 bg-slate-900/80 px-3 py-3 text-sm backdrop-blur-md sm:px-4">
          {/* Reprodução */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <Activity className="h-4 w-4 text-cyan-400" />
              <span>{tr('Tracking Temporal:')}</span>
            </span>
            <div role="group" aria-label={tr('Momento da jogada')} className="flex max-w-full overflow-x-auto rounded-xl border border-white/10 bg-slate-950/60 p-0.5">
              <button
                type="button"
                aria-pressed={effectiveTemporalPhase === 'PRE_SNAP'}
                onClick={() => {
                  setTemporalPhase('PRE_SNAP');
                  if (onSeekVideo) onSeekVideo(Math.max(0, snapMoment - 1.5));
                }}
                className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-10 ${
                  effectiveTemporalPhase === 'PRE_SNAP' ? 'bg-cyan-500/20 text-cyan-100' : 'text-slate-300 hover:bg-white/10'
                }`}
                title={tr('Ir para o momento pré-snap (-1.5s)')}
              >
                {tr('1. Pré-snap')}
              </button>
              <button
                type="button"
                aria-pressed={effectiveTemporalPhase === 'AT_SNAP'}
                onClick={() => {
                  setTemporalPhase('AT_SNAP');
                  if (onSeekVideo) onSeekVideo(snapMoment);
                }}
                className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-10 ${
                  effectiveTemporalPhase === 'AT_SNAP' ? 'bg-amber-500/20 text-amber-100' : 'text-slate-300 hover:bg-white/10'
                }`}
                title={tr('Ir para o momento exato do snap (T=0)')}
              >
                {tr('2. No snap (T=0)')}
              </button>
              <button
                type="button"
                aria-pressed={effectiveTemporalPhase === 'POST_SNAP'}
                onClick={() => {
                  setTemporalPhase('POST_SNAP');
                  if (onSeekVideo) onSeekVideo(snapMoment + 2.0);
                }}
                className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-10 ${
                  effectiveTemporalPhase === 'POST_SNAP' ? 'bg-emerald-500/20 text-emerald-100' : 'text-slate-300 hover:bg-white/10'
                }`}
                title={tr('Ir para o desenvolvimento pós-snap (+2.0s)')}
              >
                {tr('3. Pós-snap (rotas)')}
              </button>
            </div>

            {/* Botão de Sincronização em Tempo Real com o Vídeo (Opção 1) */}
            <button
              type="button"
              aria-pressed={videoSyncEnabled && videoCurrentTime != null}
              onClick={() => setVideoSyncEnabled(!videoSyncEnabled)}
              className={`${FIELD_CHIP} ${fieldChipTone(videoSyncEnabled && videoCurrentTime != null, 'cyan')}`}
              title={tr('Sincronizar a animação e fases do campinho em tempo real com o reprodutor de vídeo')}
            >
              {videoSyncEnabled && videoCurrentTime != null ? (
                <>
                  <Link2 className="h-4 w-4" />
                  <span>{fill(tr('Vídeo Sync: ON (T={time}s)'), { time: videoCurrentTime.toFixed(2) })}</span>
                  {syncState.phase === 'POST_SNAP' && (
                    <span className="text-xs text-emerald-300">
                      [{Math.round(syncState.routeProgress * 100)}%]
                    </span>
                  )}
                  {syncState.phase === 'PRE_SNAP' && Boolean(motion && motion !== 'NONE' && motion !== 'UNKNOWN') && (
                    <span className="text-xs text-amber-300">
                      [Motion: {Math.round(syncState.motionProgress * 100)}%]
                    </span>
                  )}
                </>
              ) : (
                <>
                  <Unlink className="h-4 w-4" />
                  <span>{tr('Vídeo Sync: OFF')}</span>
                </>
              )}
            </button>

            {/* Loop Animado */}
            <button
              type="button"
              aria-pressed={isPlayingTimeline}
              onClick={() => setIsPlayingTimeline(!isPlayingTimeline)}
              className={`${FIELD_CHIP} ${fieldChipTone(isPlayingTimeline, 'emerald')}`}
              title={tr('Reproduzir animação contínua da jogada (Pré-snap -> Snap -> Rotas)')}
            >
              <span>{isPlayingTimeline ? tr('Pausar') : tr('Animar jogada')}</span>
            </button>

            {/* Conceito Tático Identificado */}
            <div className="flex items-center gap-1.5 text-xs sm:ml-auto">
              <span className="text-slate-400">{tr('Conceito:')}</span>
              <span className="font-semibold text-white">
                {effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept}
              </span>
            </div>
          </div>

          {/* Camadas: cada botão liga ou desliga uma camada do campo; o ponto e a cor mostram o estado */}
          <div role="group" aria-label={tr('Camadas do campo')} className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{tr('Camadas')}</span>
            <button
              type="button"
              aria-pressed={showCoverageZones}
              onClick={() => setShowCoverageZones(!showCoverageZones)}
              className={`${FIELD_CHIP} ${fieldChipTone(showCoverageZones, 'purple')}`}
              title={tr('Exibir ou ocultar zonas de cobertura defensiva')}
            >
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${showCoverageZones ? 'bg-current' : 'bg-slate-600'}`} />
              <Layers className="h-4 w-4" />
              <span>{tr('Zonas de Cobertura')}</span>
            </button>

            {/* Toggle do Heatmap de Conflito Defensivo (Opção 3) */}
            <button
              type="button"
              aria-pressed={showConflictHeatmap}
              onClick={() => setShowConflictHeatmap(!showConflictHeatmap)}
              className={`${FIELD_CHIP} ${fieldChipTone(showConflictHeatmap, 'rose')}`}
              title={tr('Ativar heatmap de conflito e defensores vulneráveis')}
            >
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${showConflictHeatmap ? 'bg-current' : 'bg-slate-600'}`} />
              <Flame className="h-4 w-4" />
              <span>{tr('Conflito')}</span>
            </button>

            {/* Toggle de Trajetórias Visuais */}
            <button
              type="button"
              aria-pressed={showTrajectories}
              onClick={() => setShowTrajectories(!showTrajectories)}
              className={`${FIELD_CHIP} ${fieldChipTone(showTrajectories, 'cyan')}`}
              title={tr('Exibir ou ocultar linhas de rotas e pass rush')}
            >
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${showTrajectories ? 'bg-current' : 'bg-slate-600'}`} />
              <span>{tr('Rotas')}</span>
            </button>

            {/* Toggle da Matriz de Gaps e Box Advantage (Opção 4) */}
            <button
              type="button"
              aria-pressed={showGapMatrix}
              onClick={() => {
                const next = !showGapMatrix;
                setShowGapMatrix(next);
                setToastMessage(next ? tr('Matriz de gaps e run-fit ativada') : tr('Matriz de Gaps Ocultada'));
              }}
              className={`${FIELD_CHIP} ${fieldChipTone(showGapMatrix, 'emerald')}`}
              title={tr('Exibir Matriz de Gaps (Run-Fit & Box Advantage) com alocação de técnicas e vantagem numérica')}
            >
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${showGapMatrix ? 'bg-current' : 'bg-slate-600'}`} />
              <Scale className="h-4 w-4" />
              <span>{tr('Gaps')}</span>
            </button>
          </div>

          {/* Ferramentas: ações que geram, desenham ou exportam */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{tr('Ferramentas')}</span>

            {/* Botão Gerador de Contra-Ataques pelo Copilot (Opção 3) */}
            <button
              type="button"
              aria-pressed={autoCounterActive}
              onClick={() => {
                const next = !autoCounterActive;
                setAutoCounterActive(next);
                setToastMessage(
                  next
                    ? fill(tr('Contra-ataque IA ativado: {concept}'), { concept: aiAutoCounter.conceptName })
                    : tr('Retornado ao alinhamento original do snap')
                );
              }}
              className={`${FIELD_CHIP} ${fieldChipTone(autoCounterActive, 'amber')}`}
              title={tr('Gerar automaticamente o contra-ataque tático ideal pela IA contra a cobertura adversária')}
            >
              <Zap className="h-4 w-4" />
              <span>{autoCounterActive ? fill(tr('Contra-ataque: {concept}'), { concept: aiAutoCounter.conceptName.split(' ')[0] }) : tr('Contra-ataque IA')}</span>
            </button>

            {/* Botão do Modo Designer / Prancheta */}
            {enableDesignerMode && (
              <>
                <button
                  type="button"
                  aria-pressed={isDesignerMode}
                  onClick={() => { setIsDesignerMode(!isDesignerMode); setRouteDrawMode(false); setRouteDrawFor(null); }}
                  className={`${FIELD_CHIP} ${fieldChipTone(isDesignerMode, 'emerald')}`}
                  title={tr('Ativar prancheta interativa para arrastar jogadores e ajustar rotas')}
                >
                  <Edit3 className="h-4 w-4" />
                  <span>{isDesignerMode ? tr('Prancheta ATIVA') : tr('Play Designer')}</span>
                </button>

                {isDesignerMode && (
                  <>
                    <button
                      type="button"
                      aria-pressed={routeDrawMode}
                      onClick={() => { setRouteDrawMode(!routeDrawMode); setRouteDrawFor(null); }}
                      className={`${FIELD_CHIP} ${fieldChipTone(routeDrawMode, 'amber')}`}
                      title={tr('Clique num jogador e depois nos pontos do campo para traçar uma rota')}
                    >
                      <Route className="h-4 w-4" />
                      <span>{routeDrawMode ? tr('Desenhando rota') : tr('Criar rota')}</span>
                    </button>

                    {routeDrawFor && (
                      <button
                        type="button"
                        onClick={finishDrawnRoute}
                        className={`${FIELD_CHIP} ${fieldChipTone(true, 'emerald')}`}
                        title={tr('Concluir a rota (Enter)')}
                      >
                        <Save className="h-4 w-4" />
                        <span>{tr('Concluir rota')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleResetAlignment}
                      className={`${FIELD_CHIP} ${fieldChipTone(false, 'cyan')}`}
                      title={tr('Restaurar alinhamento original da IA')}
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>{tr('Resetar')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setNewPlayName(`${selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || 'Custom')} - ${effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept}`);
                        setSaveModalOpen(true);
                      }}
                      className={`${FIELD_CHIP} ${fieldChipTone(true, 'cyan')}`}
                      title={tr('Salvar esta jogada desenhada no Game Plan')}
                    >
                      <Save className="h-4 w-4" />
                      <span>{tr('Salvar no Game Plan')}</span>
                    </button>
                  </>
                )}

                {savedDesigns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSavedDrawerOpen(true)}
                    className={`${FIELD_CHIP} ${fieldChipTone(false, 'amber')}`}
                    title={tr('Ver pranchetas salvas')}
                  >
                    <FolderOpen className="h-4 w-4" />
                    <span>{fill(tr('Salvas ({count})'), { count: savedDesigns.length })}</span>
                  </button>
                )}
              </>
            )}

            {/* Botão de Exportar Playcard (Opção 4) */}
            <button
              type="button"
              onClick={handleOpenPlaycardModal}
              className={`${FIELD_CHIP} ${fieldChipTone(false, 'cyan')}`}
              title={tr('Gerar e exportar prancha tática (Playcard) em PNG ou PDF para impressão')}
            >
              <Printer className="h-4 w-4" />
              <span>{tr('Playcard')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Banner Informativo do Modo Designer Ativo */}
      {isDesignerMode && (
        <div className="flex items-center justify-between gap-2 border-b border-emerald-500/30 bg-emerald-950/40 px-3 py-1 text-xs text-emerald-300 ">
          {showConflictHeatmap && (
            <div className="flex items-center gap-1.5 text-rose-400 font-bold">
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-ping" />
              <span>{fill(tr('Heatmap de Conflito Ativo ({label})'), { label: conflictAnalysis.defenderLabel })}</span>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <Move className="h-3.5 w-3.5 text-emerald-400 animate-pulse" />
            <span>
              <strong>{tr('MODO PRANCHETA:')}</strong>{' '}
              {routeDrawMode
                ? (routeDrawFor ? tr('Clique nos pontos do campo para traçar a rota. Enter conclui, Backspace desfaz o último ponto, Esc cancela.') : tr('Clique no jogador que vai correr a rota. Esc sai do modo rota.'))
                : tr('Clique e arraste jogadores ou pontas de rotas para desenhar a jogada.')}
            </span>
          </div>
          <span className="text-xs text-emerald-400">
            {fill(tr('{moved} atletas movidos • {routes} rotas ajustadas'), { moved: Object.keys(customPositions).length, routes: Object.keys(customRoutes).length + Object.values(drawnRoutes).filter((r) => r.length > 0).length })}
          </span>
        </div>
      )}

      {/* Banner de Análise de Conflito Tático (Opção 3) */}
      {showConflictHeatmap && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-500/30 bg-rose-950/30 px-3 py-1.5 text-xs text-rose-200  backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 text-rose-400 font-bold uppercase tracking-wider">
              <Flame className="h-3.5 w-3.5 text-rose-400 animate-pulse" />
              <span>{conflictAnalysis.conflictName}:</span>
            </span>
            <span className="text-white">
              {tr('Estressando')} <strong className="text-amber-300 underline underline-offset-2">{conflictAnalysis.defenderLabel}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setConflictReadOpen((open) => !open)}
            aria-expanded={conflictReadOpen}
            title={conflictAnalysis.coachingRead}
            className={`flex items-start gap-1 text-left text-xs text-rose-300/90 hover:text-rose-200 ${conflictReadOpen ? 'w-full' : 'max-w-xl'}`}
          >
            <span className={conflictReadOpen ? 'whitespace-normal' : 'truncate'}>{conflictAnalysis.coachingRead}</span>
            <ChevronDown className={`mt-0.5 h-3.5 w-3.5 shrink-0 transition-transform ${conflictReadOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* ÁREA GRÁFICA DO CAMPINHO (SVG DINÂMICO 2D)                 */}
      {/* ========================================================= */}
      <div className={`relative w-full ${isExpanded ? 'flex-1 min-h-[480px]' : 'aspect-[16/9] max-h-[420px]'}`}>
        <svg
          ref={svgRef}
          viewBox="0 0 720 380"
          className="w-full h-full select-none"
          preserveAspectRatio="xMidYMid meet"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onClick={handleFieldClick}
          style={routeDrawFor ? { cursor: 'crosshair' } : undefined}
        >
          <defs>
            {/* Gradientes Radiais para Heatmap de Conflito e Zonas de Vulnerabilidade */}
            <radialGradient id="conflictRadialRed" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(239, 68, 68, 0.45)" />
              <stop offset="60%" stopColor="rgba(239, 68, 68, 0.18)" />
              <stop offset="100%" stopColor="rgba(239, 68, 68, 0)" />
            </radialGradient>
            <radialGradient id="conflictRadialAmber" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(245, 158, 11, 0.40)" />
              <stop offset="60%" stopColor="rgba(245, 158, 11, 0.15)" />
              <stop offset="100%" stopColor="rgba(245, 158, 11, 0)" />
            </radialGradient>
            <radialGradient id="voidRadialCyan" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(6, 182, 212, 0.35)" />
              <stop offset="70%" stopColor="rgba(6, 182, 212, 0.12)" />
              <stop offset="100%" stopColor="rgba(6, 182, 212, 0)" />
            </radialGradient>
            {/* Gradiente do gramado tático cibernético */}
            <linearGradient id="turfGradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#061811" />
              <stop offset="50%" stopColor="#082016" />
              <stop offset="100%" stopColor="#05150f" />
            </linearGradient>

            {/* Padrão de textura sutil do campo */}
            <pattern id="turfPattern" width="20" height="20" patternUnits="userSpaceOnUse">
              <rect width="20" height="20" fill="none" stroke="rgba(255,255,255,0.015)" strokeWidth="0.5" />
            </pattern>

            {/* Brilho da Linha de Scrimmage */}
            <filter id="losGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>

            {/* Brilho do 1st Down Line */}
            <filter id="firstDownGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>

            {/* Marcadores de seta */}
            <marker id="skyArrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
            </marker>
            <marker id="motionArrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
            </marker>
            {/* Marcadores de Run-Fit e Gaps (Opção 4) */}
            <marker id="gapArrowGreen" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
            </marker>
            <marker id="gapArrowAmber" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
            </marker>
            <marker id="gapArrowRed" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
            </marker>
          </defs>

          {/* Fundo do Gramado */}
          <rect width="720" height="380" fill="url(#turfGradient)" />
          <rect width="720" height="380" fill="url(#turfPattern)" />

          {/* Linhas Laterais (Sidelines) e Limites do Campo */}
          <rect x="30" y="20" width="660" height="340" fill="none" stroke="rgba(255, 255, 255, 0.25)" strokeWidth="1.5" />

          {/* Jardas Incrementais (5 em 5 jardas) */}
          {[60, 110, 160, 210, 260, 310].map((y, idx) => (
            <g key={y}>
              <line x1="30" y1={y} x2="690" y2={y} stroke="rgba(255, 255, 255, 0.12)" strokeWidth="1" strokeDasharray={y === 210 || y === 110 ? undefined : '4 4'} />
              <text x="45" y={y + 4} fill="rgba(255, 255, 255, 0.2)" fontSize="10" fontFamily="monospace" fontWeight="bold">
                {35 - idx * 5}
              </text>
              <text x="665" y={y + 4} fill="rgba(255, 255, 255, 0.2)" fontSize="10" fontFamily="monospace" fontWeight="bold">
                {35 - idx * 5}
              </text>
            </g>
          ))}

          {/* Hash Marks NCAA/College */}
          {[60, 85, 110, 135, 160, 185, 210, 235, 260, 285, 310, 335].map((hy) => (
            <g key={hy}>
              <line x1="294" y1={hy} x2="306" y2={hy} stroke="rgba(255, 255, 255, 0.3)" strokeWidth="1" />
              <line x1="414" y1={hy} x2="426" y2={hy} stroke="rgba(255, 255, 255, 0.3)" strokeWidth="1" />
            </g>
          ))}

          {/* ======================================================== */}
          {/* LINHA DE SCRIMMAGE (LOS) — Azul Ciano Brilhante          */}
          {/* ======================================================== */}
          <line
            x1="30"
            y1="210"
            x2="690"
            y2="210"
            stroke="#0ea5e9"
            strokeWidth="2.5"
            filter="url(#losGlow)"
          />
          <rect x="42" y="201" width="60" height="18" rx="4" fill="#0369a1" />
          <text x="72" y="213" fill="#ffffff" fontSize="9" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
            LOS (20 YD)
          </text>

          {/* ======================================================== */}
          {/* LINHA DE 1º DOWN (10 jardas à frente) — Amarelo Ouro     */}
          {/* ======================================================== */}
          <line
            x1="30"
            y1="110"
            x2="690"
            y2="110"
            stroke="#eab308"
            strokeWidth="2.5"
            strokeDasharray="6 3"
            filter="url(#firstDownGlow)"
          />
          <rect x="42" y="101" width="70" height="18" rx="4" fill="#854d0e" />
          <text x="77" y="113" fill="#fef08a" fontSize="9" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
            1ST DOWN (30)
          </text>

                    {/* ======================================================== */}
          {/* ZONAS DE COBERTURA & HEATMAP DE CONFLITO TÁTICO (OPÇÃO 3) */}
          {/* ======================================================== */}
          {showCoverageZones && (
            <g className="coverage-zones-layer transition-opacity duration-300 select-none">
              {(activeCoverage === 'COVER 3 SKY' || activeCoverage.includes('COVER 3')) && (
                <>
                  {/* Deep 1/3 Esquerdo (CB1) */}
                  <rect x="35" y="40" width="190" height="110" rx="10" fill="rgba(168, 85, 247, 0.12)" stroke="rgba(168, 85, 247, 0.35)" strokeDasharray="3 3" />
                  <text x="130" y="70" fill="rgba(216, 180, 254, 0.7)" fontSize="10" fontWeight="bold" textAnchor="middle">DEEP 1/3 (CB1)</text>

                  {/* Deep 1/3 Central (FS) */}
                  <rect x="245" y="40" width="230" height="110" rx="10" fill="rgba(168, 85, 247, 0.15)" stroke="rgba(168, 85, 247, 0.45)" strokeDasharray="3 3" />
                  <text x="360" y="70" fill="rgba(216, 180, 254, 0.85)" fontSize="10" fontWeight="bold" textAnchor="middle">DEEP 1/3 POST (FS)</text>

                  {/* Deep 1/3 Direito (CB2) */}
                  <rect x="495" y="40" width="190" height="110" rx="10" fill="rgba(168, 85, 247, 0.12)" stroke="rgba(168, 85, 247, 0.35)" strokeDasharray="3 3" />
                  <text x="590" y="70" fill="rgba(216, 180, 254, 0.7)" fontSize="10" fontWeight="bold" textAnchor="middle">DEEP 1/3 (CB2)</text>

                  {/* Zonas intermediárias Underneath */}
                  <ellipse cx="200" cy="170" rx="55" ry="24" fill="rgba(56, 189, 248, 0.08)" stroke="rgba(56, 189, 248, 0.3)" strokeDasharray="2 2" />
                  <text x="200" y="173" fill="rgba(125, 211, 252, 0.7)" fontSize="8" fontWeight="bold" textAnchor="middle">CURL / FLAT ESQ</text>

                  <ellipse cx="360" cy="170" rx="65" ry="24" fill="rgba(56, 189, 248, 0.08)" stroke="rgba(56, 189, 248, 0.3)" strokeDasharray="2 2" />
                  <text x="360" y="173" fill="rgba(125, 211, 252, 0.7)" fontSize="8" fontWeight="bold" textAnchor="middle">HOOK / MID HOLE</text>

                  <ellipse cx="510" cy="170" rx="60" ry="24" fill="rgba(245, 158, 11, 0.10)" stroke="rgba(245, 158, 11, 0.4)" strokeDasharray="2 2" />
                  <text x="510" y="173" fill="rgba(253, 230, 138, 0.85)" fontSize="8" fontWeight="bold" textAnchor="middle">CURL / FLAT DIR</text>

                  {/* Seta de Rotação Sky */}
                  {effectiveStrength === 'LEFT' ? (
                    <>
                      <path d="M 260 115 Q 250 135 260 150" fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="3 2" markerEnd="url(#skyArrow)" />
                      <text x="215" y="135" fill="#f59e0b" fontSize="8" fontWeight="bold">SKY ROLL</text>
                    </>
                  ) : (
                    <>
                      <path d="M 460 115 Q 470 135 460 150" fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="3 2" markerEnd="url(#skyArrow)" />
                      <text x="495" y="135" fill="#f59e0b" fontSize="8" fontWeight="bold">SKY ROLL</text>
                    </>
                  )}
                </>
              )}

              {(activeCoverage === 'COVER 2' || activeCoverage.includes('COVER 2') || activeCoverage.includes('TAMPA')) && (
                <>
                  <rect x="35" y="40" width="315" height="110" rx="10" fill="rgba(168, 85, 247, 0.14)" stroke="rgba(168, 85, 247, 0.4)" strokeDasharray="3 3" />
                  <text x="190" y="70" fill="rgba(216, 180, 254, 0.8)" fontSize="10" fontWeight="bold" textAnchor="middle">DEEP 1/2 LEFT (FS)</text>

                  <rect x="370" y="40" width="315" height="110" rx="10" fill="rgba(168, 85, 247, 0.14)" stroke="rgba(168, 85, 247, 0.4)" strokeDasharray="3 3" />
                  <text x="530" y="70" fill="rgba(216, 180, 254, 0.8)" fontSize="10" fontWeight="bold" textAnchor="middle">DEEP 1/2 RIGHT (SS)</text>

                  <ellipse cx="105" cy="190" rx="45" ry="18" fill="rgba(239, 68, 68, 0.12)" stroke="rgba(239, 68, 68, 0.4)" strokeDasharray="2 2" />
                  <text x="105" y="193" fill="rgba(252, 165, 165, 0.8)" fontSize="8" fontWeight="bold" textAnchor="middle">HARD FLAT (CB1)</text>

                  <ellipse cx="625" cy="190" rx="45" ry="18" fill="rgba(239, 68, 68, 0.12)" stroke="rgba(239, 68, 68, 0.4)" strokeDasharray="2 2" />
                  <text x="625" y="193" fill="rgba(252, 165, 165, 0.8)" fontSize="8" fontWeight="bold" textAnchor="middle">HARD FLAT (CB2)</text>

                  {/* Tampa 2 Middle Runner Drop */}
                  <ellipse cx="360" cy="145" rx="50" ry="20" fill="rgba(245, 158, 11, 0.12)" stroke="rgba(245, 158, 11, 0.4)" strokeDasharray="2 2" />
                  <text x="360" y="148" fill="rgba(253, 230, 138, 0.8)" fontSize="8" fontWeight="bold" textAnchor="middle">TAMPA 2 MIDDLE HOLE (MIKE)</text>
                </>
              )}

              {(activeCoverage === 'COVER 4' || activeCoverage.includes('COVER 4') || activeCoverage.includes('QUARTERS')) && (
                <>
                  <rect x="35" y="40" width="155" height="110" rx="8" fill="rgba(168, 85, 247, 0.12)" stroke="rgba(168, 85, 247, 0.35)" strokeDasharray="3 3" />
                  <text x="112" y="70" fill="rgba(216, 180, 254, 0.7)" fontSize="9" fontWeight="bold" textAnchor="middle">DEEP 1/4 (CB1)</text>

                  <rect x="200" y="40" width="150" height="110" rx="8" fill="rgba(168, 85, 247, 0.15)" stroke="rgba(168, 85, 247, 0.4)" strokeDasharray="3 3" />
                  <text x="275" y="70" fill="rgba(216, 180, 254, 0.85)" fontSize="9" fontWeight="bold" textAnchor="middle">DEEP 1/4 (FS)</text>

                  <rect x="365" y="40" width="150" height="110" rx="8" fill="rgba(168, 85, 247, 0.15)" stroke="rgba(168, 85, 247, 0.4)" strokeDasharray="3 3" />
                  <text x="440" y="70" fill="rgba(216, 180, 254, 0.85)" fontSize="9" fontWeight="bold" textAnchor="middle">DEEP 1/4 (SS)</text>

                  <rect x="525" y="40" width="160" height="110" rx="8" fill="rgba(168, 85, 247, 0.12)" stroke="rgba(168, 85, 247, 0.35)" strokeDasharray="3 3" />
                  <text x="605" y="70" fill="rgba(216, 180, 254, 0.7)" fontSize="9" fontWeight="bold" textAnchor="middle">DEEP 1/4 (CB2)</text>
                </>
              )}

              {(activeCoverage.includes('COVER 1') || activeCoverage.includes('MAN')) && !activeCoverage.includes('COVER 0') && (
                <>
                  <rect x="240" y="40" width="240" height="110" rx="10" fill="rgba(168, 85, 247, 0.16)" stroke="rgba(168, 85, 247, 0.45)" strokeDasharray="3 3" />
                  <text x="360" y="70" fill="rgba(216, 180, 254, 0.9)" fontSize="10" fontWeight="bold" textAnchor="middle">SINGLE-HIGH POST (FS)</text>

                  {/* Linhas de bloqueio homem-a-homem (Man-to-Man Locks) */}
                  <line x1="105" y1="210" x2="105" y2="185" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="2 2" opacity="0.6" />
                  <line x1="625" y1="210" x2="625" y2="185" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="2 2" opacity="0.6" />
                  <rect x="42" y="160" width="636" height="30" fill="rgba(245, 158, 11, 0.04)" stroke="rgba(245, 158, 11, 0.2)" strokeDasharray="2 2" rx="4" />
                  <text x="360" y="180" fill="rgba(253, 230, 138, 0.7)" fontSize="8" fontWeight="bold" textAnchor="middle">UNDERNEATH MAN-TO-MAN COVERAGE LOCK</text>
                </>
              )}

              {(activeCoverage.includes('COVER 0') || activeCoverage.includes('BLITZ')) && (
                <>
                  <rect x="35" y="40" width="650" height="90" fill="rgba(239, 68, 68, 0.08)" stroke="rgba(239, 68, 68, 0.4)" strokeDasharray="4 2" rx="6" />
                  <text x="360" y="85" fill="#fca5a5" fontSize="11" fontWeight="black" textAnchor="middle">⚠️ ZERO-DEEP SAFETY (ALL-OUT MAN / BLITZ PRESS)</text>
                </>
              )}
            </g>
          )}

          {/* ======================================================== */}
          {/* CAMADA DE HEATMAP DE CONFLITO TÁTICO & VAZIOS (OPÇÃO 3)  */}
          {/* ======================================================== */}
          {showConflictHeatmap && (
            <g className="conflict-heatmap-layer pointer-events-none select-none animate-in fade-in duration-300">
              {/* Manchas de Vazios Táticos (Voids / Soft Spots) */}
              {conflictAnalysis.voids.map((v) => (
                <g key={v.name}>
                  <ellipse
                    cx={v.x}
                    cy={v.y}
                    rx={v.rx}
                    ry={v.ry}
                    fill="url(#voidRadialCyan)"
                    stroke="rgba(6, 182, 212, 0.45)"
                    strokeWidth="1.2"
                    strokeDasharray="3 2"
                  />
                  <rect
                    x={v.x - 45}
                    y={v.y - 7}
                    width="90"
                    height="14"
                    rx="3"
                    fill="rgba(2, 6, 23, 0.85)"
                    stroke="rgba(6, 182, 212, 0.6)"
                    strokeWidth="0.8"
                  />
                  <text
                    x={v.x}
                    y={v.y + 3}
                    fill="#67e8f9"
                    fontSize="7"
                    fontWeight="bold"
                    textAnchor="middle"
                    fontFamily="monospace"
                  >
                    {v.label}
                  </text>
                </g>
              ))}
            </g>
          )}

          {/* ======================================================== */}
          {/* CAMADA DE TRAJETÓRIAS E ROTAS DA FASE 2 (SVG)            */}
          {/* ======================================================== */}
          {showTrajectories && (
            <g className="temporal-trajectories-layer pointer-events-none">
              {trajectories.map((traj) => {
                // The counter-attack and the Play Designer draw their routes in any phase: they are a suggestion / a drawing, not the played snap.
                const isPostSnap = effectiveTemporalPhase === 'POST_SNAP' || autoCounterActive || isDesignerMode;
                const isMotion = traj.type === 'PRE_SNAP_MOTION';
                if (!isPostSnap && !isMotion && effectiveTemporalPhase !== 'AT_SNAP') return null;

                return (
                  <g key={`traj-${traj.id}-${traj.label}`}>
                    {/* Linha/Curva da Trajetória */}
                    <path
                      d={traj.pathD}
                      fill="none"
                      stroke={traj.color}
                      strokeWidth={isPostSnap ? '2.2' : '1.5'}
                      strokeDasharray={traj.strokeDash || (isPostSnap ? undefined : '3 3')}
                      opacity={isPostSnap ? '0.85' : '0.5'}
                      markerEnd={`url(#${traj.markerId})`}
                    />

                    {/* Alça interativa de ajuste da ponta da rota no Modo Designer */}
                    {isDesignerMode && (
                      <g
                        onPointerDown={(e) => handlePointerDownRoute(e, traj.id)}
                        className="cursor-crosshair select-none"
                      >
                        <circle
                          cx={traj.target.x}
                          cy={traj.target.y}
                          r="6"
                          fill={traj.color}
                          stroke="#ffffff"
                          strokeWidth="1.8"
                          className="drop-shadow-lg hover:scale-125 transition-transform"
                        />
                        <circle
                          cx={traj.target.x}
                          cy={traj.target.y}
                          r="12"
                          fill="transparent"
                          className="cursor-crosshair"
                        />
                      </g>
                    )}

                    {/* Ponto de Parada / Quebra de Rota */}
                    {isPostSnap && (
                      <circle
                        cx={traj.target.x}
                        cy={traj.target.y}
                        r="3"
                        fill={traj.color}
                        opacity="0.9"
                      />
                    )}

                    {/* Rótulo da Rota / Ação Tática */}
                    {isPostSnap && (
                      <g transform={`translate(${traj.target.x}, ${traj.target.y - 8})`}>
                        <rect
                          x="-28"
                          y="-9"
                          width="56"
                          height="12"
                          rx="3"
                          fill="rgba(2, 6, 23, 0.85)"
                          stroke={traj.color}
                          strokeWidth="0.5"
                        />
                        <text
                          x="0"
                          y="0"
                          fill={autoCounterActive ? '#fef08a' : traj.color}
                          fontSize="6.5"
                          fontWeight="bold"
                          textAnchor="middle"
                          fontFamily="sans-serif"
                        >
                          {autoCounterActive
                            ? ((traj.id === 'Z' || traj.id === 'H') ? '① ' : (traj.id === 'X' ? '② ' : '③ ')) + traj.label.split(' ')[0]
                            : traj.label.split(' ')[0]}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* ======================================================== */}
          {/* MATRIZ DE GAPS NO CAMPO: o que a defesa desenhada ocupa   */}
          {/* ======================================================== */}
          {showGapMatrix && (
            <g className="gap-occupancy-layer pointer-events-none select-none">
              {gapOccupancy.map((g) => {
                const color = g.occupant === 'DL' ? '#ef4444' : g.occupant === 'LB' ? '#f59e0b' : '#10b981';
                return (
                  <g key={g.id}>
                    <rect x={g.x - 15} y={150} width={30} height={70} rx="4" fill={color} fillOpacity="0.16" stroke={color} strokeOpacity="0.6" strokeWidth="1" strokeDasharray="3 2" />
                    <text x={g.x} y={146} fill={color} fontSize="8" fontWeight="bold" textAnchor="middle" fontFamily="monospace">{g.label}</text>
                    <text x={g.x} y={232} fill={color} fontSize="6.5" fontWeight="bold" textAnchor="middle" fontFamily="monospace">
                      {g.occupant === 'DL' ? tr('OCUPADO') : g.occupant === 'LB' ? tr('LB ATRÁS') : tr('LIVRE')}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* ======================================================== */}
          {/* ROTAS DESENHADAS À MÃO NO PLAY DESIGNER                   */}
          {/* ======================================================== */}
          {Object.entries(drawnRoutes).map(([playerId, points]) => {
            const player = players.find((q) => q.id === playerId);
            if (!player || points.length === 0) return null;
            const start = getPlayerRenderPos(player);
            const d = `M ${start.x} ${start.y} ` + points.map((pt) => `L ${pt.x} ${pt.y}`).join(' ');
            const active = routeDrawFor === playerId;
            return (
              <g key={`drawn-${playerId}`} className="pointer-events-none">
                <path d={d} fill="none" stroke={active ? '#fbbf24' : '#22d3ee'} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" markerEnd={`url(#${active ? 'runArrowAmber' : 'routeArrowCyan'})`} />
                {points.map((pt, i) => <circle key={i} cx={pt.x} cy={pt.y} r="3" fill={active ? '#fbbf24' : '#22d3ee'} />)}
              </g>
            );
          })}

          {/* Avisos das camadas ligadas sem dado para desenhar (em vez de não mostrar nada) */}
          {layerNotes.map((note, i) => (
            <g key={note} className="pointer-events-none">
              <rect x={150} y={8 + i * 17} width={420} height={14} rx="4" fill="rgba(2, 6, 23, 0.82)" stroke="rgba(148, 163, 184, 0.5)" strokeWidth="0.6" />
              <text x={360} y={18 + i * 17} fill="#e2e8f0" fontSize="7.5" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">{note}</text>
            </g>
          ))}

          {/* ======================================================== */}
          {/* RENDERIZAÇÃO DOS 22 JOGADORES TÁTICOS (11x11)            */}
          {/* ======================================================== */}
          {players.map((p) => {
            const isOffense = p.side === 'OFFENSE';
            const isSelected = selectedPlayer?.id === p.id;
            const renderPos = getPlayerRenderPos(p);

            return (
              <g
                key={p.id}
                onClick={(e) => { if (routeDrawMode) { if (!routeDrawFor) e.stopPropagation(); return; } setSelectedPlayer(isSelected ? null : p); }}
                onPointerDown={(e) => handlePointerDownPlayer(e, p)}
                className={`group focus:outline-none select-none ${isDesignerMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                tabIndex={0}
                role="button"
                aria-label={fill(tr('{side}: {role} ({position})'), { side: p.side === 'OFFENSE' ? tr('Ataque') : tr('Defesa'), role: tr(p.role), position: p.position })}
              >
                {/* Hitbox estável de 44px de diâmetro (elimina hover flicker) */}
                <circle cx={renderPos.x} cy={renderPos.y} r="22" fill="transparent" className="cursor-pointer" />

                {/* Indicador de arraste ativo no atleta */}
                {isDesignerMode && (
                  <circle
                    cx={renderPos.x}
                    cy={renderPos.y}
                    r="16"
                    fill="none"
                    stroke={isOffense ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 113, 133, 0.45)'}
                    strokeWidth="1.2"
                    strokeDasharray="2 2"
                    className="pointer-events-none"
                  />
                )}
                {draggedEntity?.id === p.id && (
                  <g className="pointer-events-none">
                    <circle cx={renderPos.x} cy={renderPos.y} r="20" fill="none" stroke="#38bdf8" strokeWidth="2" className="animate-ping" />
                    <rect x={renderPos.x - 28} y={renderPos.y - 30} width="56" height="13" rx="3" fill="rgba(2, 6, 23, 0.9)" stroke="#38bdf8" strokeWidth="0.8" />
                    <text x={renderPos.x} y={renderPos.y - 21} fill="#38bdf8" fontSize="7.5" fontWeight="bold" textAnchor="middle" fontFamily="monospace">
                      X:{renderPos.x} Y:{renderPos.y}
                    </text>
                  </g>
                )}

                {/* Halo de Destaque no Defensor em Conflito (Opção 3) */}
                {showConflictHeatmap && p.side === 'DEFENSE' && p.id === conflictAnalysis.conflictedDefenderId && (
                  <g className="pointer-events-none">
                    <ellipse
                      cx={renderPos.x}
                      cy={renderPos.y}
                      rx="32"
                      ry="24"
                      fill="url(#conflictRadialRed)"
                      className="animate-pulse"
                    />
                    <circle
                      cx={renderPos.x}
                      cy={renderPos.y}
                      r="25"
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth="1.8"
                      strokeDasharray="4 2"
                    />
                    <g transform={`translate(${renderPos.x}, ${renderPos.y - 26})`}>
                      <rect
                        x="-38"
                        y="-8"
                        width="76"
                        height="15"
                        rx="3"
                        fill="rgba(153, 27, 27, 0.95)"
                        stroke="#ef4444"
                        strokeWidth="1"
                      />
                      <text
                        x="0"
                        y="2.5"
                        fill="#fee2e2"
                        fontSize="6.8"
                        fontWeight="bold"
                        textAnchor="middle"
                        fontFamily="sans-serif"
                      >
                        {tr('⚠️ EM CONFLITO')}
                      </text>
                    </g>
                  </g>
                )}

                {/* Halo concêntrico fixo no jogador quando selecionado */}
                {isSelected && (
                  <>
                    <circle
                      cx={renderPos.x}
                      cy={renderPos.y}
                      r="19"
                      fill="none"
                      stroke={isOffense ? '#38bdf8' : '#fb7185'}
                      strokeWidth="2"
                      strokeDasharray="4 2"
                      opacity="0.95"
                    />
                    <circle
                      cx={renderPos.x}
                      cy={renderPos.y}
                      r="22"
                      fill={isOffense ? 'rgba(56, 189, 248, 0.15)' : 'rgba(251, 113, 133, 0.15)'}
                      stroke={isOffense ? '#38bdf8' : '#fb7185'}
                      strokeWidth="1"
                      opacity="0.6"
                    />
                  </>
                )}

                {/* Efeito sutil de hover estático */}
                <circle
                  cx={renderPos.x}
                  cy={renderPos.y}
                  r="17"
                  fill="none"
                  stroke={isOffense ? '#38bdf8' : '#fb7185'}
                  strokeWidth="1.5"
                  className="opacity-0 transition-opacity duration-150 group-hover:opacity-60 pointer-events-none"
                />

                {/* Círculo do Jogador */}
                <circle
                  cx={renderPos.x}
                  cy={renderPos.y}
                  r="13"
                  fill={isOffense ? (p.unit === 'QB' ? '#0369a1' : '#082f49') : (p.unit === 'DB' ? '#4c0519' : '#881337')}
                  stroke={isOffense ? (isSelected ? '#38bdf8' : '#0ea5e9') : (isSelected ? '#fda4af' : '#f43f5e')}
                  strokeWidth={isSelected ? '2.5' : '1.8'}
                  className="transition-colors duration-150 drop-shadow-md group-hover:stroke-white group-hover:brightness-125 pointer-events-none"
                />

                {/* Símbolo do Snapper/Bola no Center */}
                {p.id === 'C' && (
                  <ellipse cx={renderPos.x} cy={renderPos.y - 14} rx="4" ry="2.5" fill="#b45309" stroke="#fef08a" strokeWidth="0.8" className="pointer-events-none" />
                )}

                {/* Indicador de Movimento Pré-Snap no Atleta */}
                {p.inMotion && (
                  <g className="pointer-events-none">
                    <path
                      d={`M ${p.x + (effectiveStrength === 'LEFT' ? -18 : 18)} ${p.y} L ${p.x + (effectiveStrength === 'LEFT' ? -34 : 34)} ${p.y}`}
                      stroke="#38bdf8"
                      strokeWidth="2"
                      strokeDasharray="2 2"
                      markerEnd="url(#motionArrow)"
                    />
                    <text
                      x={p.x + (effectiveStrength === 'LEFT' ? -26 : 26)}
                      y={p.y - 6}
                      fill="#38bdf8"
                      fontSize="7"
                      fontWeight="bold"
                      textAnchor="middle"
                    >
                      MOTION
                    </text>
                  </g>
                )}

                {/* Badge de Scout / Perfil Disponível (Opção 2) */}
                {p.profile && (
                  <g transform={`translate(${renderPos.x + 9}, ${renderPos.y - 9})`} className="pointer-events-none">
                    <circle r="4" fill={isOffense ? '#0284c7' : '#e11d48'} stroke="#ffffff" strokeWidth="0.8" />
                    <text y="1.5" fill="#ffffff" fontSize="4.5" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">★</text>
                  </g>
                )}

                {/* Etiqueta / Número da Camisa ou Posição do Jogador */}
                <text
                  x={renderPos.x}
                  y={renderPos.y + (labelMode === 'JERSEY' ? 3.5 : (labelMode === 'NAME' ? 3.0 : 3.5))}
                  fill={isOffense ? '#e0f2fe' : '#ffe4e6'}
                  fontSize={
                    labelMode === 'JERSEY'
                      ? (String(p.jerseyNo ?? '').length > 2 ? '8' : '9.5')
                      : (labelMode === 'NAME' ? '7.5' : (p.label.length > 2 ? '8.5' : '9.5'))
                  }
                  fontWeight="bold"
                  fontFamily={labelMode === 'JERSEY' ? 'monospace' : 'sans-serif'}
                  textAnchor="middle"
                  className="pointer-events-none select-none"
                >
                  {getPlayerDisplayText(p)}
                </text>

                {/* Tag Secundária de Posição / Camisa no Modo Camisa ou Nome */}
                {labelMode !== 'POSITION' && (
                  <g transform={`translate(${renderPos.x}, ${renderPos.y + 19})`} className="pointer-events-none">
                    <rect
                      x="-14"
                      y="-5.5"
                      width="28"
                      height="11"
                      rx="2.5"
                      fill="rgba(2, 6, 23, 0.9)"
                      stroke={isOffense ? 'rgba(56, 189, 248, 0.5)' : 'rgba(251, 113, 133, 0.5)'}
                      strokeWidth="0.6"
                    />
                    <text
                      x="0"
                      y="2.5"
                      fill={isOffense ? '#7dd3fc' : '#fda4af'}
                      fontSize="6"
                      fontWeight="bold"
                      textAnchor="middle"
                      fontFamily="monospace"
                    >
                      {p.position}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>

        {/* Toast de Confirmação */}
        {toastMessage && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-slate-950/95 px-3.5 py-1.5 text-[11px] font-bold text-emerald-300 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Modal de Exportação do Scout Playcard (Opção 4) */}
        {playcardModalOpen && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4 animate-in fade-in duration-200">
            <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl space-y-5 font-sans max-h-[90vh] flex flex-col">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-cyan-950 border border-cyan-700/60 text-cyan-400">
                    <Printer className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <span>{tr('Gerador de Scout Playcards & Pranchas Táticas')}</span>
                      <span className="rounded bg-emerald-950 border border-emerald-700/60 px-1.5 py-0.2 text-[9px] text-emerald-300 font-mono">
                        PNG / PDF
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      {tr('Exportação profissional de fichas de estudo prontas para impressão e reuniões de equipe.')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPlaycardModalOpen(false)}
                  className="rounded p-1 text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
                {/* Campos de Personalização */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 mb-1 font-semibold">{tr('Título do Playcard / Jogada:')}</label>
                    <input
                      type="text"
                      value={playcardTitle}
                      onChange={(e) => setPlaycardTitle(e.target.value)}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none font-mono"
                      placeholder="Ex: Trips Right - Seam Especial"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1 font-semibold">{tr('Oponente / Matchup (Opcional):')}</label>
                    <input
                      type="text"
                      value={playcardOpponent}
                      onChange={(e) => setPlaycardOpponent(e.target.value)}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none font-mono"
                      placeholder="Ex: Flamengo Imperadores"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1 font-semibold">{tr('Chaves de Execução / Notas para os Atletas:')}</label>
                  <textarea
                    value={playcardNotes}
                    onChange={(e) => setPlaycardNotes(e.target.value)}
                    rows={2}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none resize-none font-mono"
                    placeholder={tr('Ex: QB: Ler primeiro o Apex defender. Se ele recuar no seam, bola imediata no flat...')}
                  />
                </div>

                {/* Prévia do Dossiê do Playcard */}
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5 font-mono text-[11px]">
                  <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                    <span className="font-bold text-cyan-400">{tr('RESUMO DOS METADADOS TÁTICOS')}</span>
                    <span className="text-slate-500">{tr('Resolução: 1600x900 HD')}</span>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-slate-300">
                    <div className="bg-slate-900/80 p-2 rounded border border-slate-800">
                      <span className="text-[10px] text-slate-500 block">{tr('Esquema:')}</span>
                      <strong className="text-amber-300">{effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept}</strong>
                    </div>
                    <div className="bg-slate-900/80 p-2 rounded border border-slate-800">
                      <span className="text-[10px] text-slate-500 block">{tr('Formação:')}</span>
                      <strong className="text-cyan-300">{selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || 'Auto AI')}</strong>
                    </div>
                    <div className="bg-slate-900/80 p-2 rounded border border-slate-800">
                      <span className="text-[10px] text-slate-500 block">{tr('Cobertura:')}</span>
                      <strong className="text-purple-300">{activeCoverage}</strong>
                    </div>
                    <div className="bg-slate-900/80 p-2 rounded border border-slate-800">
                      <span className="text-[10px] text-slate-500 block">{tr('Conflito:')}</span>
                      <strong className="text-rose-400">{conflictAnalysis.defenderLabel}</strong>
                    </div>
                  </div>

                  <div className="text-slate-400 text-[10px] pt-1">
                    <span className="text-rose-300 font-bold">{tr('Leitura de Conflito:')} </span>
                    {conflictAnalysis.coachingRead}
                  </div>
                </div>
              </div>

              {/* Ações de Exportação */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleCopyTacticalSummary}
                  className="flex items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:text-white transition"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{tr('Copiar Resumo')}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPlaycardModalOpen(false)}
                    className="rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:text-white"
                  >
                    {tr('Fechar')}
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="flex items-center gap-1.5 rounded border border-purple-500/50 bg-purple-950/60 px-3.5 py-2 text-xs font-bold text-purple-300 hover:bg-purple-900/60 transition shadow-sm"
                  >
                    <Printer className="h-3.5 w-3.5 text-purple-400" />
                    <span>{tr('Imprimir / PDF')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isExportingPng}
                    onClick={handleExportPng}
                    className="flex items-center gap-1.5 rounded bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 transition shadow-md shadow-cyan-950 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{isExportingPng ? 'Gerando Imagem...' : '📸 Baixar PNG (1600x900)'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal de Salvar Jogada no Game Plan */}
        {saveModalOpen && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in duration-150">
            <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4 font-sans">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2 text-white font-bold text-sm">
                  <Save className="h-4 w-4 text-cyan-400" />
                  <span>{tr('Salvar Jogada no Game Plan')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSaveModalOpen(false)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-300 mb-1 font-semibold">{tr('Nome da Jogada / Ajuste:')}</label>
                  <input
                    type="text"
                    value={newPlayName}
                    onChange={(e) => setNewPlayName(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none font-mono"
                    placeholder="Ex: Trips Right - Seam Especial vs Cover 3"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1 font-semibold">{tr('Notas Táticas do Coach (Opcional):')}</label>
                  <textarea
                    value={newPlayNotes}
                    onChange={(e) => setNewPlayNotes(e.target.value)}
                    rows={2}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none resize-none font-mono"
                    placeholder={tr('Ex: Explorar o apex defender com motion do slot #2...')}
                  />
                </div>

                <div className="rounded bg-slate-950 p-2.5 border border-slate-800 text-[11px] text-slate-400 space-y-1 font-mono">
                  <div><strong className="text-slate-300">{tr('Formação:')}</strong> {selectedPreset !== 'AUTO_AI' ? selectedPreset : (formation || 'Auto AI')}</div>
                  <div><strong className="text-slate-300">{tr('Conceito:')}</strong> {effectivePlayType === 'RUN' ? effectiveRunFamily : effectivePassConcept}</div>
                  <div><strong className="text-slate-300">{tr('Modificações:')}</strong> {fill(tr('{moved} atletas movidos, {routes} rotas ajustadas'), { moved: Object.keys(customPositions).length, routes: Object.keys(customRoutes).length })}</div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setSaveModalOpen(false)}
                  className="rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
                >
                  {tr('Cancelar')}
                </button>
                <button
                  type="button"
                  onClick={handleSavePlayDesign}
                  className="rounded bg-cyan-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 shadow-md shadow-cyan-950"
                >
                  {tr('Salvar na Prancheta')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal / Drawer de Scouting Completo do Atleta (Opção 2) */}
        {profileDrawerOpen && activeScoutProfile && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4 animate-in fade-in duration-200">
            <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col font-sans">
              {/* Header do Perfil */}
              <div className="flex items-start justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 flex-col items-center justify-center rounded-xl bg-cyan-950 border-2 border-cyan-500 font-mono font-black text-cyan-300 shadow-lg shadow-cyan-950">
                    <span className="text-[10px] leading-tight text-slate-400">#</span>
                    <span className="text-lg font-black leading-tight">{activeScoutProfile.jerseyNo}</span>
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-white">{activeScoutProfile.playerName || fill(tr('Atleta #{number}'), { number: activeScoutProfile.jerseyNo ?? '?' })}</h3>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-cyan-300 border border-slate-700 font-bold">
                        {activeScoutProfile.team}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5 font-mono">
                      {activeScoutProfile.role} • Grupo: <strong className="text-cyan-400">{activeScoutProfile.positionGroup}</strong> • Lado: {activeScoutProfile.side}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setProfileDrawerOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Corpo do Scouting: Métricas & Tendências */}
              <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs font-mono">
                {/* 1. Alinhamentos & Alavancagens Observadas */}
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
                  <div className="text-[11px] font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Target className="h-3.5 w-3.5" />
                    <span>{fill(tr('Telemetria de Alinhamento ({count} snaps identificados)'), { count: activeScoutProfile.identifiableSnaps })}</span>
                  </div>

                  {/* Press vs Off */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">Press ({activeScoutProfile.pressSnaps})</span>
                      <span className="text-slate-400">Off-Man / Cushion ({activeScoutProfile.offSnaps})</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800 flex">
                      <div
                        className="bg-cyan-500 transition-all duration-500"
                        style={{
                          width: `${(activeScoutProfile.pressSnaps / Math.max(1, activeScoutProfile.pressSnaps + activeScoutProfile.offSnaps)) * 100}%`
                        }}
                      />
                      <div
                        className="bg-purple-500 transition-all duration-500"
                        style={{
                          width: `${(activeScoutProfile.offSnaps / Math.max(1, activeScoutProfile.pressSnaps + activeScoutProfile.offSnaps)) * 100}%`
                        }}
                      />
                    </div>
                  </div>

                  {/* Inside vs Outside Leverage */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">Inside Leverage ({activeScoutProfile.insideLeverage})</span>
                      <span className="text-slate-400">Outside Leverage ({activeScoutProfile.outsideLeverage})</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800 flex">
                      <div
                        className="bg-emerald-500 transition-all duration-500"
                        style={{
                          width: `${(activeScoutProfile.insideLeverage / Math.max(1, activeScoutProfile.insideLeverage + activeScoutProfile.outsideLeverage)) * 100}%`
                        }}
                      />
                      <div
                        className="bg-amber-500 transition-all duration-500"
                        style={{
                          width: `${(activeScoutProfile.outsideLeverage / Math.max(1, activeScoutProfile.insideLeverage + activeScoutProfile.outsideLeverage)) * 100}%`
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Tells & Indicadores Físicos de Ataque */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-rose-950/70 bg-rose-950/20 p-3">
                    <div className="text-[10px] text-rose-300 font-bold uppercase">{tr('Aberturas Precoces de Quadril')}</div>
                    <div className="text-xl font-black text-rose-400 mt-1">{activeScoutProfile.earlyHipOpenings}</div>
                    <p className="text-[10px] text-slate-400 mt-1">{tr('Gira o quadril antes da quebra da rota em stems verticais.')}</p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-[10px] text-slate-400 font-bold uppercase">{tr('Liberações Verticais Concedidas')}</div>
                    <div className="text-xl font-black text-cyan-300 mt-1">{activeScoutProfile.verticalReleases}</div>
                    <p className="text-[10px] text-slate-400 mt-1">{tr('Permite avanço limpo de recebedores pelo seam profundo.')}</p>
                  </div>
                </div>

                {/* 3. Tendência Chave dos Agentes VQC */}
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-amber-300 uppercase">{tr('Tendência Tática Primária')}</span>
                    <span className="rounded bg-amber-950 border border-amber-800 px-2 py-0.5 text-[9px] text-amber-300 font-bold">
                      {activeScoutProfile.tendencyConfidence} CONFIDENCE
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 bg-slate-900 p-2.5 rounded-lg border border-slate-800 leading-relaxed">
                    &ldquo;{activeScoutProfile.primaryTendency}&rdquo;
                  </p>
                </div>

                {/* 4. Como Explorar & O que Não Assumir */}
                <div className="space-y-2">
                  <div className="rounded-xl border border-emerald-950/80 bg-emerald-950/30 p-3 space-y-1">
                    <span className="text-[10px] font-bold text-emerald-400 uppercase">{tr('🎯 Como Explorar no Game Plan:')}</span>
                    <p className="text-xs text-emerald-200">{activeScoutProfile.exploitNote}</p>
                  </div>
                  <div className="rounded-xl border border-rose-950/80 bg-rose-950/30 p-3 space-y-1">
                    <span className="text-[10px] font-bold text-rose-400 uppercase">{tr('⚠️ O que NÃO Assumir (Armadilha):')}</span>
                    <p className="text-xs text-rose-200">{activeScoutProfile.doNotAssume}</p>
                  </div>
                </div>

                {/* 5. Snaps de Suporte (Lineage) */}
                {Array.isArray(activeScoutProfile.supportingSnapIds) && activeScoutProfile.supportingSnapIds.length > 0 && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">{tr('Snaps de Evidência Auditada:')}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {activeScoutProfile.supportingSnapIds.map((sId) => (
                        <span
                          key={sId}
                          className="rounded bg-slate-900 border border-slate-700 px-2 py-0.5 text-[10px] text-cyan-300 font-mono"
                        >
                          {sId}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Rodapé do Perfil */}
              <div className="flex justify-end pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setProfileDrawerOpen(false)}
                  className="rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white px-5 py-2 text-xs font-bold transition shadow-lg shadow-cyan-950"
                >
                  {tr('Concluir Inspeção')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal de Edição de Camisa / Atleta (Opção 2) */}
        {editJerseyModalOpen && editingPlayer && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4 animate-in fade-in duration-150">
            <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4 font-sans">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2 text-white font-bold text-sm">
                  <Shirt className="h-4 w-4 text-cyan-400" />
                  <span>{fill(tr('Personalizar Atleta ({position})'), { position: editingPlayer.position })}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditJerseyModalOpen(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-300 mb-1 font-semibold">{tr('Número da Camisa (Jersey #):')}</label>
                  <input
                    type="number"
                    value={editJerseyInput}
                    onChange={(e) => setEditJerseyInput(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none font-mono"
                    placeholder="Ex: 24"
                    min={0}
                    max={99}
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1 font-semibold">{tr('Nome / Sobrenome do Atleta:')}</label>
                  <input
                    type="text"
                    value={editNameInput}
                    onChange={(e) => setEditNameInput(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none font-mono"
                    placeholder="Ex: A. Silva"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditJerseyModalOpen(false)}
                  className="rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
                >
                  {tr('Cancelar')}
                </button>
                <button
                  type="button"
                  onClick={handleSaveCustomJersey}
                  className="rounded bg-cyan-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 shadow-md shadow-cyan-950"
                >
                  {tr('Salvar Camisa')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Drawer / Modal de Jogadas Salvas */}
        {savedDrawerOpen && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in duration-150">
            <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col font-sans">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2 text-white font-bold text-sm">
                  <FolderOpen className="h-4 w-4 text-amber-400" />
                  <span>{fill(tr('Jogadas Salvas na Prancheta ({count})'), { count: savedDesigns.length })}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSavedDrawerOpen(false)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {savedDesigns.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 text-xs font-mono">
                    Nenhuma jogada salva ainda. Arraste jogadores no campo e clique em &quot;Salvar no Game Plan&quot;!
                  </div>
                ) : (
                  savedDesigns.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950 p-3 hover:border-slate-700 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white text-xs truncate">{d.name}</span>
                          <span className="rounded bg-cyan-950 border border-cyan-800 px-1.5 py-0.2 text-[9px] text-cyan-300 font-mono">
                            {d.playType} • {d.passConcept || d.runFamily}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                          {tr('Formação:')} <strong className="text-slate-300">{d.formation}</strong> • {fill(tr('Criado às {time}'), { time: d.createdAt })}
                        </div>
                        {d.notes && (
                          <p className="text-[10px] text-slate-400 italic mt-1 bg-slate-900/60 p-1.5 rounded border border-slate-800 font-mono">
                            &ldquo;{d.notes}&rdquo;
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleLoadDesign(d)}
                          className="rounded bg-emerald-950/70 border border-emerald-600/50 px-2.5 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-900/80 transition"
                          title={tr('Carregar esta jogada no Campinho')}
                        >
                          {tr('Carregar')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDesign(d.id)}
                          className="rounded p-1 text-slate-500 hover:text-rose-400 hover:bg-rose-950/50 transition"
                          title={tr('Excluir jogada salva')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setSavedDrawerOpen(false)}
                  className="rounded border border-slate-700 bg-slate-800 px-4 py-1.5 text-xs text-slate-300 hover:text-white"
                >
                  {tr('Fechar')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* CARD INFORMATIVO FLUTUANTE DO JOGADOR SELECIONADO       */}
        {/* ======================================================== */}
        {selectedPlayer ? (
          <div className="absolute bottom-3 left-3 right-3 rounded-lg border border-slate-700 bg-slate-900/95 p-3 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                {/* Jersey Badge Grande com Estilo Esportivo */}
                <div
                  className={`flex h-10 w-10 flex-col items-center justify-center rounded-lg border font-mono font-black ${
                    selectedPlayer.side === 'OFFENSE'
                      ? 'bg-cyan-950/80 border-cyan-600 text-cyan-300 shadow-md shadow-cyan-950'
                      : 'bg-rose-950/80 border-rose-600 text-rose-300 shadow-md shadow-rose-950'
                  }`}
                >
                  <span className="text-[8px] leading-none text-slate-400">#</span>
                  <span className="text-sm font-extrabold leading-none">
                    {selectedPlayer.jerseyNo ?? '?'}
                  </span>
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-white">
                      {selectedPlayer.playerName || tr(selectedPlayer.role)}
                    </span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-mono text-cyan-300 border border-slate-700">
                      {selectedPlayer.position} • {tr(selectedPlayer.alignment)}
                    </span>
                    {selectedPlayer.profile && (
                      <span className="rounded bg-emerald-950 border border-emerald-800 px-1.5 py-0.5 text-[9px] font-mono text-emerald-300 flex items-center gap-1">
                        <UserCheck className="h-2.5 w-2.5" />
                        {tr('Scout Verificado')}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    <strong className="text-slate-400">{tr('Função:')}</strong> {tr(selectedPlayer.role)} •{' '}
                    <strong className="text-slate-400">{tr('Atribuição:')}</strong> {tr(selectedPlayer.responsibility)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {selectedPlayer.profile && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveScoutProfile(selectedPlayer.profile || null);
                      setProfileDrawerOpen(true);
                      onSelectPlayerProfile?.(selectedPlayer.profile!);
                    }}
                    className="flex items-center gap-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white px-2.5 py-1 text-[11px] font-bold shadow-md shadow-cyan-950 transition"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>{tr('Scouting Completo')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlayer(selectedPlayer);
                    setEditJerseyInput(String(selectedPlayer.jerseyNo || ''));
                    setEditNameInput(selectedPlayer.playerName || '');
                    setEditJerseyModalOpen(true);
                  }}
                  className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white px-2 py-1 text-[11px] font-medium transition"
                  title={tr('Editar número da camisa ou nome deste atleta')}
                >
                  <Shirt className="h-3 w-3 text-cyan-400" />
                  <span>{tr('Editar')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPlayer(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  title={tr('Fechar detalhes do jogador')}
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="pointer-events-none absolute bottom-2.5 right-3 text-xs text-slate-400 bg-slate-950/80 px-2 py-0.5 rounded border border-slate-800">
            {tr('Dica: clique em qualquer jogador para inspecionar alinhamento e técnica')}
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* BANNER / CARTÃO TÁTICO DO CONTRA-ATAQUE DA IA (OPÇÃO 3)    */}
      {/* ========================================================= */}
      {autoCounterActive && (
        <div className="mx-3 my-2 rounded-xl border border-amber-500/50 bg-gradient-to-br from-slate-950 via-amber-950/20 to-slate-950 p-3.5 font-mono shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-500/20 pb-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 shadow-md">
                <Zap className="h-5 w-5 text-amber-400 fill-amber-400" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-wide">
                    {fill(tr('Contra-Ataque Recomendado pela IA: {concept}'), { concept: aiAutoCounter.conceptName })}
                  </span>
                  <span className="rounded bg-amber-950 border border-amber-800 px-2 py-0.5 text-[9px] text-amber-300 font-bold">
                    {tr(aiAutoCounter.coachingBadge)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  {tr('Contra:')} <strong className="text-rose-400">{aiAutoCounter.targetCoverage}</strong> • {tr('Alvo em Conflito:')}{' '}
                  <strong className="text-amber-400">{tr(aiAutoCounter.conflictedDefender)}</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveAutoCounter}
                className="flex items-center gap-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold shadow-md shadow-emerald-950 transition"
                title={tr('Salvar este contra-ataque no Game Plan Board')}
              >
                <Save className="h-3.5 w-3.5" />
                <span>{tr('Salvar no Game Plan')}</span>
              </button>
              <button
                type="button"
                onClick={() => setAutoCounterActive(false)}
                className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1.5 text-xs transition"
                title={tr('Desativar e voltar ao alinhamento original')}
              >
                {tr('✕ Voltar')}
              </button>
            </div>
          </div>

          {/* Estratégia Tática & Explicação */}
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-3 text-xs">
            {/* Coluna 1: Estratégia de Ataque */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 space-y-1">
              <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                <Lightbulb className="h-3 w-3 text-amber-400" />
                <span>{tr('Estratégia do Conceito:')}</span>
              </div>
              <p className="text-slate-200 text-[11px] leading-relaxed">
                {tr(aiAutoCounter.strategy)}
              </p>
            </div>

            {/* Coluna 2: Árvore de Leitura do QB */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 space-y-2 md:col-span-2">
              <div className="text-[10px] font-bold text-cyan-400 uppercase flex items-center gap-1">
                <Target className="h-3 w-3 text-cyan-400" />
                <span>{tr('Progressão de Leitura do Quarterback (Gatilho Temporal):')}</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {aiAutoCounter.readProgression.map((prog) => (
                  <div key={prog.step} className="rounded bg-slate-950/80 p-2 border border-slate-800 space-y-0.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-amber-300">{fill(tr('Passo {step}: {target}'), { step: prog.step, target: tr(prog.target) })}</span>
                      <span className="text-[9px] text-slate-500 font-mono">{prog.tempo}</span>
                    </div>
                    <p className="text-[10px] text-slate-400 leading-tight">
                      {tr(prog.instruction)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* BANNER / CARD DA MATRIZ DE GAPS & VANTAGEM DE BLOQUEIO (OPÇÃO 4) */}
      {/* ========================================================= */}
      {showGapMatrix && (
        <div className="mx-3 my-2 rounded-xl border border-emerald-500/40 bg-gradient-to-br from-slate-950 via-emerald-950/20 to-slate-950 p-3.5 font-mono shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-300">
          {/* Header com Scoreboard do Box Advantage */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 pb-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 shadow-md">
                <Scale className="h-4.5 w-4.5 text-emerald-400" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-black text-emerald-300 uppercase tracking-wide">
                    {tr('Matriz de Gaps & Vantagem de Bloqueio (Run-Fit & Box Advantage)')}
                  </span>
                  <span className={`rounded px-2 py-0.5 text-[9px] font-bold border ${
                    gapMatrixAnalysis.status === 'LIGHT_BOX'
                      ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
                      : gapMatrixAnalysis.status === 'LOADED_BOX'
                      ? 'bg-rose-950/80 border-rose-500 text-rose-300'
                      : 'bg-amber-950/80 border-amber-500 text-amber-300'
                  }`}>
                    {gapMatrixAnalysis.statusBadge}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Front: <strong className="text-cyan-400">{activeFront}</strong> • {tr('Força:')}{' '}
                  <strong className="text-cyan-400">{effectiveStrength}</strong> • {tr('Caixa:')}{' '}
                  <strong className="text-white">{fill(tr('{count} Bloqueadores'), { count: gapMatrixAnalysis.offenseBlockers })}</strong> vs{' '}
                  <strong className="text-white">{fill(tr('{count} Defensores'), { count: gapMatrixAnalysis.defenseDefenders })}</strong> (Ratio:{' '}
                  <span className={gapMatrixAnalysis.boxRatio > 0 ? 'text-emerald-400 font-bold' : gapMatrixAnalysis.boxRatio < 0 ? 'text-rose-400 font-bold' : 'text-amber-400 font-bold'}>
                    {gapMatrixAnalysis.boxRatio > 0 ? `+${gapMatrixAnalysis.boxRatio}` : gapMatrixAnalysis.boxRatio}
                  </span>)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setOverrideRunConcept(gapMatrixAnalysis.bestAlley.recommendedRun);
                  setToastMessage(fill(tr('⚡ Corrida Aplicada: {run} no {gap}!'), { run: tr(gapMatrixAnalysis.bestAlley.recommendedRun), gap: gapMatrixAnalysis.bestAlley.name }));
                }}
                className="flex items-center gap-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold shadow-md shadow-emerald-950 transition"
                title={tr('Aplicar o conceito ideal de corrida no melhor gap')}
              >
                <Zap className="h-3.5 w-3.5" />
                <span>{fill(tr('⚡ Atacar Melhor Gap ({label})'), { label: gapMatrixAnalysis.bestAlley.label })}</span>
              </button>

              {overrideRunConcept && (
                <button
                  type="button"
                  onClick={() => {
                    setOverrideRunConcept(null);
                    setToastMessage(tr('Conceito de corrida resetado'));
                  }}
                  className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-1.5 text-xs transition"
                  title={tr('Resetar conceito de corrida aplicado')}
                >
                  {tr('Resetar')}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowGapMatrix(false)}
                className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-1.5 text-xs transition"
                title={tr('Ocultar Matriz de Gaps')}
              >
                {tr('✕ Fechar')}
              </button>
            </div>
          </div>

          {/* Cards de Destaque: Melhor Alley & Gap de Maior Risco */}
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-3 text-xs">
            {/* Card 1: Melhor Alley de Corrida */}
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5 space-y-1">
              <div className="text-[10px] font-bold text-emerald-400 uppercase flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{tr('Melhor Corredor (Run Alley):')}</span>
                </span>
                <span className="rounded bg-emerald-900/60 border border-emerald-500/40 px-1.5 py-0.2 text-[9px] text-emerald-300 font-bold">
                  Gap {gapMatrixAnalysis.bestAlley.label} [+1]
                </span>
              </div>
              <p className="text-white text-[12px] font-bold">
                {gapMatrixAnalysis.bestAlley.name} • {tr(gapMatrixAnalysis.bestAlley.recommendedRun)}
              </p>
              <p className="text-slate-300 text-[11px] leading-tight">
                {gapMatrixAnalysis.bestAlley.coachingKey}
              </p>
            </div>

            {/* Card 2: Gap Mais Protegido (Maior Risco) */}
            <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-2.5 space-y-1">
              <div className="text-[10px] font-bold text-rose-400 uppercase flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                  <span>{tr('Gap Mais Protegido (Evitar):')}</span>
                </span>
                <span className="rounded bg-rose-900/60 border border-rose-500/40 px-1.5 py-0.2 text-[9px] text-rose-300 font-bold">
                  Gap {gapMatrixAnalysis.worstAlley.label} [-1]
                </span>
              </div>
              <p className="text-white text-[12px] font-bold">
                {gapMatrixAnalysis.worstAlley.name} • {gapMatrixAnalysis.worstAlley.assignedDefender ? gapMatrixAnalysis.worstAlley.assignedDefender.technique : tr('Sobrecarga Defensiva')}
              </p>
              <p className="text-slate-300 text-[11px] leading-tight">
                {gapMatrixAnalysis.worstAlley.coachingKey}
              </p>
            </div>

            {/* Card 3: Diretriz Geral do Game Plan */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 space-y-1">
              <div className="text-[10px] font-bold text-cyan-400 uppercase flex items-center gap-1">
                <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
                <span>{tr('Diretriz Tática de Corrida:')}</span>
              </div>
              <p className="text-slate-200 text-[11px] leading-tight">
                {gapMatrixAnalysis.overallAdvice}
              </p>
            </div>
          </div>

          {/* Tabela Comparativa de Telemetria dos 8 Gaps */}
          <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/80">
            <table className="w-full text-left text-[11px]">
              <thead className="border-b border-slate-800 bg-slate-900/90 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-2.5 py-1.5 font-bold">Gap</th>
                  <th className="px-2.5 py-1.5 font-bold">{tr('Atribuição Defensiva')}</th>
                  <th className="px-2.5 py-1.5 font-bold">{tr('Bloqueadores Ofensivos')}</th>
                  <th className="px-2.5 py-1.5 font-bold text-center">{tr('Balanço')}</th>
                  <th className="px-2.5 py-1.5 font-bold">{tr('Conceito Recomendado')}</th>
                  <th className="px-2.5 py-1.5 font-bold">{tr('Foco Tático')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/80 text-slate-300">
                {gapMatrixAnalysis.gaps.map((gap) => {
                  const isSelected = selectedGapId === gap.id;
                  const isBest = gapMatrixAnalysis.bestAlley.id === gap.id;
                  const isWorst = gapMatrixAnalysis.worstAlley.id === gap.id;

                  return (
                    <tr
                      key={gap.id}
                      onClick={() => setSelectedGapId(selectedGapId === gap.id ? null : gap.id)}
                      className={`cursor-pointer transition-colors hover:bg-slate-900/60 ${
                        isSelected ? 'bg-cyan-950/40 ring-1 ring-cyan-500/50' : isBest ? 'bg-emerald-950/20' : isWorst ? 'bg-rose-950/10' : ''
                      }`}
                    >
                      <td className="px-2.5 py-1.5 whitespace-nowrap font-bold">
                        <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] border ${
                          gap.status === 'OFFENSE_ADVANTAGE'
                            ? 'bg-emerald-950 border-emerald-600 text-emerald-300'
                            : gap.status === 'DEFENSE_OVERLOAD'
                            ? 'bg-rose-950 border-rose-600 text-rose-300'
                            : 'bg-amber-950 border-amber-600 text-amber-300'
                        }`}>
                          {gap.label} {isBest ? '★' : ''}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap text-slate-200">
                        {gap.assignedDefender ? (
                          <span className="font-mono text-[10px]">
                            <strong className="text-rose-400">{gap.assignedDefender.position}</strong>: {gap.assignedDefender.technique}
                          </span>
                        ) : (
                          <span className="text-slate-500 text-[10px] italic">{tr('Sem defensor direto')}</span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap text-cyan-300 font-mono text-[10px]">
                        {gap.assignedBlockers.join(' + ')}
                      </td>
                      <td className="px-2.5 py-1.5 text-center whitespace-nowrap">
                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                          gap.advantageScore > 0
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : gap.advantageScore < 0
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        }`}>
                          {gap.advantageScore > 0 ? fill(tr('+{score} Vantagem'), { score: gap.advantageScore }) : gap.advantageScore < 0 ? fill(tr('{score} Sobrecarga'), { score: gap.advantageScore }) : tr('0 Neutro')}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap text-white font-medium">
                        {tr(gap.recommendedRun)}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-400 text-[10px] max-w-xs truncate" title={gap.coachingKey}>
                        {gap.coachingKey}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* FOOTER DA LEGENDA: IDENTIFICADORES TÉCNICOS ADICIONAIS    */}
      {/* ========================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-slate-900/40 px-3 py-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cyan-400" />
            <span>{tr('Ataque: Linha Ofensiva & Skill Players')}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            <span>{tr('Defesa: DL / LB (Rubi) & Secundária (Bordô)')}</span>
          </div>
          {motion && motion !== 'NONE' && motion !== 'UNKNOWN' && (
            <div className="flex items-center gap-1.5 text-cyan-300">
              <span className="h-2 w-2 rounded-full bg-cyan-300" />
              <span>{fill(tr('Movimento: {motion}'), { motion })}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-slate-500">{tr('Hash marks NCAA: 40 pés de largura')}</span>
        </div>
      </div>
    </div>
  );
};
