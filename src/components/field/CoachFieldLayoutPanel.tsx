import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SnapMaster } from '../../../server/types/football';
import { isLayoutCurrent, type CoachFieldLayoutInput } from '../../../server/football/coachFieldLayout';
import { estimateSpacingFromNeighbourLine, HASH_MARK_SPAN_YARDS, MIN_RECTANGLE_WIDTH_YARDS, type FieldCalibrationInput, type Pt } from '../../../shared/fieldCalibration';
import { api } from '../../api/client';
import { CoachFieldLayoutBoard } from './CoachFieldLayoutBoard';
import { selectFieldProposals } from './playerProposalLogic';
import { summarizeNumberReading, type NumberReadingSummary } from './yardNumberLogic';
import { LATERAL_LABEL, isSidelineToHash, lateralFromSaved, lateralGeometry, type LateralRef, type SidelineAt } from './lateralReference';
import type { PlayerProposal } from '../../../server/football/playerProposal';

type Player = CoachFieldLayoutInput['players'][number];
type Mode = 'CAL' | 'SCALE' | 'BALL' | 'OFFENSE' | 'DEFENSE';
type Drag = { kind: 'cal'; index: number } | { kind: 'ball' } | { kind: 'player'; id: string } | null;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
/** What lies on the side of points 1 and 4 and on the side of points 2 and 3. */
const lineNames = (ref: LateralRef, sidelineAt: SidelineAt): { side14: string; side23: string } => {
  if (isSidelineToHash(ref)) return sidelineAt === 'P14' ? { side14: 'lateral', side23: 'fileira de hash' } : { side14: 'fileira de hash', side23: 'lateral' };
  const one = ref === 'SIDELINES' ? 'lateral' : 'fileira de hash';
  return { side14: one, side23: one };
};
const modeHelp = (mode: Mode, ref: LateralRef, sidelineAt: SidelineAt): string => {
  const { side14, side23 } = lineNames(ref, sidelineAt);
  const line = side14;
  switch (mode) {
    case 'CAL': return `Clique nos 4 cantos de um retângulo do campo, nesta ordem: 1) linha A × ${side14} (lado dos pontos 1 e 4), 2) linha A × ${side23}, 3) linha B × ${side23}, 4) linha B × ${side14}.`
      + (ref === 'SIDELINES' ? '' : ' As laterais não precisam aparecer no vídeo: o campo é completado pela largura padrão.');
    case 'SCALE': return `Clique onde a linha pintada VIZINHA da linha A (a primeira depois dela, em direção à B, 5 jardas adiante) cruza a ${line} 1, a mesma dos pontos 1 e 4. A distância entre A e B é calculada pela perspectiva.`;
    case 'BALL': return 'Clique onde está a bola (linha de scrimmage).';
    case 'OFFENSE': return 'Clique nos pés de cada jogador do ATAQUE (até 11). Arraste para ajustar.';
    default: return 'Clique nos pés de cada jogador da DEFESA (até 11). Arraste para ajustar.';
  }
};

export const CoachFieldLayoutPanel: React.FC<{ snap: SnapMaster; onSaved: (snap: SnapMaster) => void }> = ({ snap, onSaved }) => {
  const frames = useMemo(
    () => (snap.extractedFrames || []).filter(f => f.phase === 'SNAP' || f.phase === 'PRE-SNAP'),
    [snap.extractedFrames]
  );
  const saved = isLayoutCurrent(snap.coachFieldLayout, snap) ? snap.coachFieldLayout : null;
  const staleSaved = Boolean(snap.coachFieldLayout) && !saved;

  const [frameIndex, setFrameIndex] = useState<number>(
    saved?.frameIndex ?? frames.find(f => f.phase === 'SNAP')?.index ?? frames[0]?.index ?? 0
  );
  const [calPts, setCalPts] = useState<Pt[]>(saved ? [...saved.calibration.imagePoints] : []);
  const [ball, setBall] = useState<Pt | null>(saved ? saved.calibration.ball : null);
  const [players, setPlayers] = useState<Player[]>(saved ? saved.players : []);
  // No default: a wrong distance silently stretches the whole diagram, so the coach must state it.
  const [spacing, setSpacing] = useState<number | null>(saved?.calibration.lineSpacingYards ?? null);
  const [width, setWidth] = useState<number>(saved?.calibration.fieldWidthYards ?? 53.33);
  const initialLateral = lateralFromSaved(saved?.calibration.rectangleWidthYards, saved?.calibration.rectangleOffsetYards, saved?.calibration.fieldWidthYards ?? 53.33);
  const [lateralRef, setLateralRef] = useState<LateralRef>(initialLateral.ref);
  // Only for 'lateral até hash': which pair of corners lies on the sideline.
  const [sidelineAt, setSidelineAt] = useState<SidelineAt>(initialLateral.sidelineAt);
  // The reference only changes how the four clicked corners are read; it does not move them.
  const [lateralChanged, setLateralChanged] = useState(false);
  const [customWidth, setCustomWidth] = useState<number | null>(initialLateral.custom);
  const [attackToward, setAttackToward] = useState<'A' | 'B'>(saved?.calibration.attackToward ?? 'B');
  const [mode, setMode] = useState<Mode>(saved ? 'OFFENSE' : 'CAL');
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // Optional extra click (the painted line next to A) used only to compute the distance A-B; not stored.
  const [scalePt, setScalePt] = useState<Pt | null>(null);
  const [scaleInfo, setScaleInfo] = useState('');
  const [proposing, setProposing] = useState(false);
  // Points that came from line detection and that the coach has not touched yet. Never saved silently.
  const [proposedSpacing, setProposedSpacing] = useState<number | null>(null);
  const [proposalPending, setProposalPending] = useState(false);
  // After a broadcast-view proposal the lateral reference is unknown until the coach picks it (blocks saving).
  const [lateralToConfirm, setLateralToConfirm] = useState(false);
  // Detector boxes waiting for the coach to say which colour group is the offence; then markers waiting for review.
  const [rawPlayers, setRawPlayers] = useState<PlayerProposal | null>(null);
  const [playersPending, setPlayersPending] = useState(false);
  const [proposingPlayers, setProposingPlayers] = useState(false);
  const [readingNumbers, setReadingNumbers] = useState(false);
  const [numberSummary, setNumberSummary] = useState<NumberReadingSummary | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // A new snap or new evidence starts from what the server says is current, never from another snap.
  useEffect(() => {
    setNotice('');
    setError('');
  }, [snap.snapId, snap.evidenceVersion, snap.snapMomentSeconds]);

  const lateral = lateralGeometry(lateralRef, customWidth, width, sidelineAt);
  const rectWidth = lateral.width; // undefined = sidelines, null = custom not filled in yet
  const rectOffset = lateral.offset; // undefined = rectangle centred on the field
  const rectWidthValid = rectWidth === undefined || (rectWidth !== null && rectWidth >= MIN_RECTANGLE_WIDTH_YARDS && rectWidth <= width);
  const calibration: FieldCalibrationInput | null =
    calPts.length === 4 && ball && spacing !== null && spacing >= 5 && rectWidthValid
      ? {
          imagePoints: calPts as FieldCalibrationInput['imagePoints'], lineSpacingYards: spacing, fieldWidthYards: width, attackToward, ball,
          ...(rectWidth === undefined || rectWidth === null ? {} : { rectangleWidthYards: Number(rectWidth.toFixed(4)) }),
          ...(rectOffset === undefined ? {} : { rectangleOffsetYards: Number(rectOffset.toFixed(4)) })
        }
      : null;

  const toNorm = (e: React.PointerEvent): Pt => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  };
  const nextId = (side: 'OFFENSE' | 'DEFENSE') => {
    const prefix = side === 'OFFENSE' ? 'O' : 'D';
    for (let i = 1; i <= 11; i++) if (!players.some(p => p.id === `${prefix}${i}`)) return `${prefix}${i}`;
    return null;
  };

  const onBoxPointerDown = (e: React.PointerEvent) => {
    const pt = toNorm(e);
    setNotice('');
    if (mode === 'CAL') {
      if (calPts.length < 4) {
        const next = [...calPts, pt];
        setCalPts(next);
        if (next.length === 4) {
          setLateralChanged(false);
          // The distance A-B has no default, so guide the coach to the scale click first when it is still empty.
          setMode(spacing === null ? 'SCALE' : ball ? 'OFFENSE' : 'BALL');
        }
      }
    } else if (mode === 'SCALE') {
      if (calPts.length !== 4) return;
      const r = estimateSpacingFromNeighbourLine(calPts as FieldCalibrationInput['imagePoints'], pt);
      if (!r.ok) {
        setScaleInfo('');
        setError(`Esse clique não fica entre as linhas A e B na ${lineNames(lateralRef, sidelineAt).side14} 1. Clique onde a linha vizinha da A cruza a mesma linha dos pontos 1 e 4.`);
        return;
      }
      const rounded = Math.min(100, Math.max(5, Math.round(r.spacingYards / 5) * 5));
      setError('');
      setScalePt(pt);
      setSpacing(rounded);
      setScaleInfo(`Calculado pela perspectiva: ${r.spacingYards.toFixed(1)} jardas, arredondado para ${rounded}. Confira: deve ser o número de intervalos de 5 jardas entre A e B vezes 5.`);
      setMode(ball ? 'OFFENSE' : 'BALL');
    } else if (mode === 'BALL') {
      setBall(pt);
      setMode('OFFENSE');
    } else {
      const side = mode;
      const id = nextId(side);
      if (!id) {
        setError(`Já há 11 jogadores no ${side === 'OFFENSE' ? 'ataque' : 'defesa'}.`);
        return;
      }
      setError('');
      setPlayers(list => [...list, { id, side, image: pt }]);
      setSelected(id);
    }
  };

  const startDrag = (e: React.PointerEvent, d: NonNullable<Drag>, id: string) => {
    e.stopPropagation();
    boxRef.current?.setPointerCapture(e.pointerId);
    setDrag(d);
    setSelected(id);
  };
  const onBoxPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const pt = toNorm(e);
    if (drag.kind === 'cal') { setProposalPending(false); setScalePt(null); setScaleInfo(''); setCalPts(list => list.map((p, i) => (i === drag.index ? pt : p))); }
    else if (drag.kind === 'ball') setBall(pt);
    else setPlayers(list => list.map(p => (p.id === drag.id ? { ...p, image: pt } : p)));
  };
  const endDrag = () => setDrag(null);

  const removeSelected = () => {
    if (!selected) return;
    setPlayers(list => list.filter(p => p.id !== selected));
    setSelected(null);
  };
  const proposeCalibration = async () => {
    if (proposing) return;
    setProposing(true); setError(''); setNotice('');
    try {
      // What the coach already chose is what the broadcast-view proposal must follow (the image alone cannot say which rows).
      const asked = lateralRef === 'SIDELINES' ? undefined
        : isSidelineToHash(lateralRef) ? { kind: 'SIDE_HASH' as const, sidelineAt }
        : { kind: 'HASH' as const };
      const { result } = await api.proposeFieldCalibration(snap.snapId, frameIndex, asked);
      if (!result.ok) {
        setError(`Não encontrei as linhas do campo neste frame (${result.reason}). Marque os 4 pontos à mão.`);
        return;
      }
      setCalPts(result.proposal.imagePoints.map(p => ({ x: p.x, y: p.y })));
      setProposedSpacing(result.proposal.lineSpacingYardsSuggestion);
      setProposalPending(true);
      setBall(null);
      setMode('BALL');
      if (result.view === 'BROADCAST') {
        if (asked) {
          // The points follow the reference the coach chose, so no further choice is needed, only the visual check.
          setNotice(isSidelineToHash(lateralRef)
            ? `Proposta para vista de transmissão seguindo "${LATERAL_LABEL[lateralRef]}": confira se os pontos ${sidelineAt === 'P14' ? '1 e 4 estão na lateral' : '2 e 3 estão na lateral'} e os outros dois na fileira de hash mais próxima.`
            : `Proposta para vista de transmissão seguindo "${LATERAL_LABEL[lateralRef]}": confira se os 4 pontos estão sobre as duas fileiras de hash.`);
        } else {
          // Nothing chosen yet (default = sidelines): the image does not say which rows the points sit on, the coach must.
          setLateralToConfirm(true);
          setNotice('Proposta para vista de transmissão: os pontos estão em duas linhas de jarda e em duas fileiras de tracinhos, mas a imagem não diz quais fileiras são. ' +
            'Escolha em "Linhas laterais clicadas" o que está nos pontos (dois hash, ou lateral até hash) e proponha de novo, ou confirme o tipo atual; só dá para salvar depois disso.');
        }
      } else {
        setNotice('Proposta automática por detecção de linhas: confira os 4 pontos sobre o vídeo e arraste os que estiverem fora do lugar.');
      }
    } catch (e: any) {
      setError(e?.body?.errorCode === 'CALIBRATION_PROPOSAL_UNAVAILABLE'
        ? 'A calibração automática só está disponível no ambiente local configurado. Marque os 4 pontos à mão.'
        : (e?.body?.error || e?.message || 'Não foi possível propor a calibração.'));
    } finally {
      setProposing(false);
    }
  };
  const proposePlayers = async () => {
    if (proposingPlayers) return;
    setProposingPlayers(true); setError(''); setNotice('');
    try {
      const { result } = await api.proposeFieldPlayers(snap.snapId, frameIndex);
      if (result.groups.length < 2) {
        setError('O detector não separou duas cores de uniforme neste frame. Marque os jogadores à mão.');
        return;
      }
      setRawPlayers(result);
    } catch (e: any) {
      setError(e?.body?.errorCode === 'PLAYER_PROPOSAL_UNAVAILABLE'
        ? 'A proposta automática de jogadores só está disponível no ambiente local configurado. Marque os jogadores à mão.'
        : (e?.body?.error || e?.message || 'Não foi possível propor os jogadores.'));
    } finally {
      setProposingPlayers(false);
    }
  };
  const readNumbers = async () => {
    if (readingNumbers || calPts.length !== 4 || spacing === null || !rectWidthValid) return;
    setReadingNumbers(true); setError(''); setNotice(''); setNumberSummary(null);
    try {
      const { result } = await api.readFieldNumbers(snap.snapId, frameIndex, {
        imagePoints: calPts.map(p => ({ x: p.x, y: p.y })), lineSpacingYards: spacing, fieldWidthYards: width,
        ...(rectWidth !== undefined && rectWidth !== null ? { rectangleWidthYards: rectWidth } : {}),
        ...(rectOffset !== undefined ? { rectangleOffsetYards: rectOffset } : {})
      });
      setNumberSummary(summarizeNumberReading(result, spacing));
    } catch (e: any) {
      setError(e?.body?.errorCode === 'YARD_NUMBER_READING_UNAVAILABLE'
        ? 'A leitura dos números só está disponível no ambiente local configurado (Python + Tesseract).'
        : (e?.body?.error || e?.message || 'Não foi possível ler os números do campo.'));
    } finally {
      setReadingNumbers(false);
    }
  };
  const chooseOffenseGroup = (group: 0 | 1) => {
    if (!rawPlayers || calPts.length !== 4) return;
    const sel = selectFieldProposals(rawPlayers.boxes, calPts, group);
    setPlayers(sel.players);
    setSelected(null);
    setPlayersPending(true);
    setRawPlayers(null);
    const c = sel.counts;
    setNotice(
      `Proposta automática: ${c.offense} no ataque e ${c.defense} na defesa dentro do campo calibrado. ` +
      `Ignorados: ${c.outsideField} fora do campo, ${c.unknownColour} sem cor legível, ${c.overCap} além de 11 por lado. ` +
      'Árbitros, técnicos e jogadores trocados de lado podem estar entre eles: remova, mova ou complete à mão.'
    );
  };
  const changeFrame = (index: number) => {
    setScalePt(null); setScaleInfo(''); setNumberSummary(null); setLateralToConfirm(false);
    setRawPlayers(null); setPlayersPending(false);
    setProposalPending(false); setProposedSpacing(null);
    setFrameIndex(index);
    if (saved && saved.frameIndex === index) {
      setCalPts([...saved.calibration.imagePoints]);
      setBall(saved.calibration.ball);
      setPlayers(saved.players);
      setMode('OFFENSE');
    } else {
      setCalPts([]); setBall(null); setPlayers([]); setSelected(null); setMode('CAL');
    }
    setNotice('');
    setError('');
  };

  const save = async () => {
    if (!calibration || players.length === 0 || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await api.saveCoachFieldLayout(snap.snapId, {
        expectedRevision: snap.fieldLayoutRevision ?? 0,
        expectedEvidenceVersion: snap.evidenceVersion ?? 1,
        expectedSnapMomentSeconds: snap.snapMomentSeconds,
        frameIndex,
        calibration,
        players
      });
      onSaved(updated);
      setNotice('Marcação salva. O campo abaixo repete exatamente o que você marcou.');
    } catch (e: any) {
      setError(e?.body?.error || e?.message || 'Não foi possível salvar a marcação.');
    } finally {
      setBusy(false);
    }
  };

  const imgSrc = `/api/snaps/${encodeURIComponent(snap.snapId)}/frames/${frameIndex}?evidenceVersion=${snap.evidenceVersion ?? 1}`;
  const counts = {
    off: players.filter(p => p.side === 'OFFENSE').length,
    def: players.filter(p => p.side === 'DEFENSE').length
  };
  const pct = (n: number) => `${n * 100}%`;
  const modeBtn = (m: Mode, label: string) => (
    <button type="button" key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
      className={`rounded border px-2 py-1 ${mode === m ? 'border-cyan-500 bg-cyan-950 text-cyan-200' : 'border-slate-700 bg-slate-900 text-slate-300'}`}>
      {label}
    </button>
  );

  return (
    <section className="mx-2 mb-3 space-y-3 rounded border border-cyan-900/80 bg-slate-950 p-3 font-mono text-xs text-slate-300 sm:mx-3"
      aria-label="Formação no vídeo marcada pelo treinador">
      <div>
        <h3 className="font-bold text-cyan-300">FORMAÇÃO NO VÍDEO — MARCAÇÃO DO TREINADOR</h3>
        <p className="text-slate-400">
          Marque a posição real de cada jogador no frame do T=0. O campo repete exatamente essas posições; nada é inventado ou deduzido pela IA.
        </p>
      </div>

      {staleSaved && (
        <p role="status" className="rounded border border-amber-600/50 bg-amber-950/30 p-2 text-amber-200">
          Havia uma marcação anterior, mas o T=0 ou os frames deste snap mudaram depois dela. Ela foi descartada da tela; marque de novo.
        </p>
      )}
      {frames.length === 0 ? (
        <p className="text-amber-300">Este snap ainda não tem frames do T=0 extraídos. Confirme o T=0 e extraia os frames primeiro.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-slate-300">Frame
              <select value={frameIndex} onChange={e => changeFrame(Number(e.target.value))}
                className="mt-1 block rounded border border-slate-700 bg-slate-900 p-1.5">
                {frames.map(f => <option key={f.index} value={f.index}>#{f.index} {f.phase} {f.offsetFromSnapSeconds}s</option>)}
              </select>
            </label>
            <label className="text-slate-300">Distância entre as linhas A e B (jardas)
              <input type="number" min={5} max={100} step={5} value={spacing ?? ''} placeholder="obrigatório"
                onChange={e => setSpacing(e.target.value === '' ? null : Number(e.target.value))}
                className={`mt-1 block w-28 rounded border bg-slate-900 p-1.5 ${spacing === null ? 'border-amber-500' : 'border-slate-700'}`} />
            </label>
            <label className="text-slate-300">Largura do campo (jardas)
              <input type="number" min={40} max={60} step={0.01} value={width}
                onChange={e => setWidth(Number(e.target.value))}
                className="mt-1 block w-24 rounded border border-slate-700 bg-slate-900 p-1.5" />
            </label>
            <label className="text-slate-300">Linhas laterais clicadas nos pontos 1 a 4
              <select value={lateralRef} onChange={e => { setLateralRef(e.target.value as LateralRef); setLateralToConfirm(false); if (calPts.length === 4 && !lateralToConfirm) setLateralChanged(true); }}
                className="mt-1 block rounded border border-slate-700 bg-slate-900 p-1.5">
                {(Object.keys(LATERAL_LABEL) as LateralRef[]).map(k => <option key={k} value={k}>{LATERAL_LABEL[k]}</option>)}
              </select>
            </label>
            {lateralToConfirm && (
              <button type="button" onClick={() => setLateralToConfirm(false)}
                className="self-end rounded border border-amber-600 px-2 py-1.5 text-amber-200 hover:text-white">
                Confirmar: {LATERAL_LABEL[lateralRef]}
              </button>
            )}
            {isSidelineToHash(lateralRef) && (
              <label className="text-slate-300">Qual é a lateral?
                <select value={sidelineAt} onChange={e => { setSidelineAt(e.target.value as SidelineAt); if (calPts.length === 4) setLateralChanged(true); }}
                  className="mt-1 block rounded border border-slate-700 bg-slate-900 p-1.5">
                  <option value="P14">Pontos 1 e 4 na lateral, 2 e 3 no hash</option>
                  <option value="P23">Pontos 2 e 3 na lateral, 1 e 4 no hash</option>
                </select>
              </label>
            )}
            {lateralRef === 'CUSTOM' && (
              <label className="text-slate-300">Distância entre elas (jardas)
                <input type="number" min={MIN_RECTANGLE_WIDTH_YARDS} max={width} step={0.01} value={customWidth ?? ''} placeholder="obrigatório"
                  onChange={e => setCustomWidth(e.target.value === '' ? null : Number(e.target.value))}
                  className={`mt-1 block w-28 rounded border bg-slate-900 p-1.5 ${rectWidthValid ? 'border-slate-700' : 'border-amber-500'}`} />
              </label>
            )}
            <label className="text-slate-300">O ataque avança para a linha
              <select value={attackToward} onChange={e => setAttackToward(e.target.value as 'A' | 'B')}
                className="mt-1 block rounded border border-slate-700 bg-slate-900 p-1.5">
                <option value="B">B (clicada nos pontos 3 e 4)</option>
                <option value="A">A (clicada nos pontos 1 e 2)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {modeBtn('CAL', `1 Calibrar (${calPts.length}/4)`)}
            {modeBtn('SCALE', `1b Escala ${scalePt ? '✓' : '(opcional)'}`)}
            {modeBtn('BALL', `2 Bola ${ball ? '✓' : ''}`)}
            {modeBtn('OFFENSE', `3 Ataque (${counts.off}/11)`)}
            {modeBtn('DEFENSE', `4 Defesa (${counts.def}/11)`)}
            <button type="button" onClick={() => void proposeCalibration()} disabled={proposing}
              className="rounded border border-amber-700 px-2 py-1 text-amber-200 hover:text-white disabled:opacity-40">
              {proposing ? 'Detectando linhas...' : 'Propor calibração (automático)'}
            </button>
            {/* Redo only the four corners: the ball and the players are clicks on the image and stay valid. */}
            <button type="button" onClick={() => { setCalPts([]); setMode('CAL'); setProposalPending(false); setProposedSpacing(null); setScalePt(null); setScaleInfo(''); setLateralChanged(false); }}
              className="rounded border border-slate-700 px-2 py-1 text-slate-400 hover:text-white">Refazer calibração</button>
            <button type="button" onClick={removeSelected} disabled={!selected || !players.some(p => p.id === selected)}
              className="rounded border border-slate-700 px-2 py-1 text-slate-400 hover:text-white disabled:opacity-40">Remover jogador selecionado</button>
            <button type="button" onClick={() => void proposePlayers()}
              disabled={proposingPlayers || calPts.length !== 4 || proposalPending || players.length > 0}
              title={calPts.length !== 4 ? 'Calibre o campo primeiro' : proposalPending ? 'Confirme os 4 pontos primeiro' : players.length > 0 ? 'Limpe os jogadores antes' : undefined}
              className="rounded border border-amber-700 px-2 py-1 text-amber-200 hover:text-white disabled:opacity-40">
              {proposingPlayers ? 'Detectando jogadores...' : 'Propor jogadores (automático)'}
            </button>
            <button type="button" onClick={() => { setPlayers([]); setSelected(null); setRawPlayers(null); setPlayersPending(false); }}
              className="rounded border border-slate-700 px-2 py-1 text-slate-400 hover:text-white">Limpar jogadores</button>
            <button type="button" onClick={() => void readNumbers()}
              disabled={readingNumbers || calPts.length !== 4 || spacing === null || !rectWidthValid}
              title={calPts.length !== 4 || spacing === null ? 'Calibre o campo e informe a distância A-B primeiro' : undefined}
              className="rounded border border-amber-700 px-2 py-1 text-amber-200 hover:text-white disabled:opacity-40">
              {readingNumbers ? 'Lendo números...' : 'Ler números do campo (automático)'}
            </button>
          </div>
          {numberSummary && (
            <p role="status" className={`flex flex-wrap items-center gap-2 ${numberSummary.level === 'warn' ? 'text-amber-300' : 'text-emerald-300'}`}>
              {numberSummary.text}
              {numberSummary.suggestedSpacing !== null && (
                <button type="button"
                  onClick={() => {
                    setSpacing(numberSummary.suggestedSpacing);
                    setNotice(`Distância A-B ajustada para ${numberSummary.suggestedSpacing} jardas pela leitura dos números. Confira o diagrama e salve só se estiver certo.`);
                    setNumberSummary(null);
                  }}
                  className="rounded border border-amber-700 px-2 py-0.5 text-amber-200 hover:text-white">
                  Usar {numberSummary.suggestedSpacing} jardas entre A e B
                </button>
              )}
            </p>
          )}
          {spacing === null && (
            <p role="status" className="text-amber-300">
              Informe a distância entre as linhas A e B: conte os intervalos de 5 jardas entre elas no vídeo e multiplique por 5.
              Sem isso o diagrama não é calculado (um valor errado estica ou comprime a profundidade).
            </p>
          )}
          {rawPlayers && (
            <div role="status" className="flex flex-wrap items-center gap-2 rounded border border-amber-600/50 bg-amber-950/30 p-2 text-amber-200">
              O detector achou {rawPlayers.boxes.length} pessoas no frame (inclui árbitros, técnicos e gente fora do campo) e separou dois grupos por cor de uniforme.
              Qual grupo é o ATAQUE?
              {rawPlayers.groups.map(g => (
                <button type="button" key={g.id} onClick={() => chooseOffenseGroup(g.id as 0 | 1)}
                  className="flex items-center gap-2 rounded border border-amber-700 px-2 py-0.5 hover:text-white">
                  <span className="inline-block h-3 w-3 rounded-sm border border-white" style={{ background: `rgb(${g.meanRgb.join(',')})` }} />
                  Uniforme {g.label} ({g.count})
                </button>
              ))}
              <button type="button" onClick={() => setRawPlayers(null)} className="rounded border border-slate-700 px-2 py-0.5 text-slate-400 hover:text-white">Cancelar</button>
            </div>
          )}
          {playersPending && (
            <p role="status" className="flex flex-wrap items-center gap-2 text-amber-300">
              Estes jogadores vieram da detecção, não de você. Só dá para salvar depois de revisá-los e confirmar.
              <button type="button" onClick={() => setPlayersPending(false)}
                className="rounded border border-amber-700 px-2 py-0.5 text-amber-200 hover:text-white">Confirmar jogadores</button>
            </p>
          )}
          {proposalPending && (
            <p role="status" className="flex flex-wrap items-center gap-2 text-amber-300">
              Os 4 pontos vieram da detecção, não de você. Só dá para salvar depois que você os confirmar (ou mover algum).
              <button type="button" onClick={() => setProposalPending(false)}
                className="rounded border border-amber-700 px-2 py-0.5 text-amber-200 hover:text-white">Confirmar os 4 pontos</button>
            </p>
          )}
          {proposedSpacing !== null && (
            <p role="status" className="flex flex-wrap items-center gap-2 text-amber-300">
              A detecção sugere {proposedSpacing} jardas entre as linhas A e B ({proposedSpacing / 5} intervalos de 5). É só uma sugestão: confira no vídeo.
              <button type="button" onClick={() => setSpacing(proposedSpacing)}
                className="rounded border border-amber-700 px-2 py-0.5 text-amber-200 hover:text-white">Usar {proposedSpacing}</button>
            </p>
          )}
          {lateralChanged && (
            <p role="alert" className="rounded border border-amber-600/60 bg-amber-950/30 p-2 text-amber-200">
              Você trocou a referência lateral depois de clicar os 4 pontos. Isso só muda como o app lê os pontos: eles continuam onde estavam,
              então o diagrama fica errado. Clique em "Refazer calibração" e marque os 4 cantos sobre {lateralRef === 'SIDELINES' ? 'as laterais' : isSidelineToHash(lateralRef) ? 'uma lateral e a fileira de hash (ver a ordem acima)' : 'as duas fileiras de hash'}.
              A bola e os jogadores já marcados são mantidos.
            </p>
          )}
          {scaleInfo && <p role="status" className="text-violet-300">{scaleInfo}</p>}
          <p className="text-cyan-200">{modeHelp(mode, lateralRef, sidelineAt)}</p>

          <div ref={boxRef} data-testid="field-layout-frame"
            className={`relative w-full select-none overflow-hidden rounded border border-slate-700 ${drag ? 'cursor-grabbing' : 'cursor-crosshair'}`}
            style={{ touchAction: 'none' }}
            onPointerDown={onBoxPointerDown} onPointerMove={onBoxPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
            <img src={imgSrc} alt={`Frame #${frameIndex} do snap`} draggable={false} className="block w-full" />
            {calPts.length >= 2 && (
              <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                <polygon points={calPts.map(p => `${p.x * 100},${p.y * 100}`).join(' ')}
                  fill="rgba(251,191,36,0.10)" stroke="#fbbf24" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              </svg>
            )}
            {proposalPending && (
              <div className="pointer-events-none absolute left-2 top-2 rounded bg-amber-500/90 px-2 py-0.5 text-[10px] font-bold text-black">
                PONTOS PROPOSTOS — NÃO CONFIRMADOS
              </div>
            )}
            {calPts.map((p, i) => (
              <div key={`c${i}`} onPointerDown={e => startDrag(e, { kind: 'cal', index: i }, `c${i}`)}
                className="absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-sm border border-white bg-amber-500 text-[10px] font-bold text-black"
                style={{ left: pct(p.x), top: pct(p.y) }} title={`Ponto de calibração ${i + 1}`}>{i + 1}</div>
            ))}
            {scalePt && (
              <div className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white bg-violet-500"
                style={{ left: pct(scalePt.x), top: pct(scalePt.y) }} title="Linha vizinha da A (5 jardas)" />
            )}
            {ball && (
              <div onPointerDown={e => startDrag(e, { kind: 'ball' }, 'ball')}
                className="absolute h-3.5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border border-white bg-orange-500"
                style={{ left: pct(ball.x), top: pct(ball.y) }} title="Bola" />
            )}
            {players.map(p => (
              <div key={p.id} onPointerDown={e => startDrag(e, { kind: 'player', id: p.id }, p.id)}
                className={`absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border-2 text-[8px] font-bold text-white ${
                  p.side === 'OFFENSE' ? 'bg-cyan-600' : 'bg-rose-600'} ${selected === p.id ? 'border-yellow-300' : playersPending ? 'border-dashed border-amber-300' : 'border-white'}`}
                style={{ left: pct(p.image.x), top: pct(p.image.y) }} title={p.id}>{p.id}</div>
            ))}
          </div>

          <CoachFieldLayoutBoard calibration={calibration} players={players} />

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void save()} disabled={!calibration || players.length === 0 || busy || proposalPending || playersPending || lateralToConfirm}
              className="rounded border border-cyan-700 bg-cyan-950 px-3 py-2 text-cyan-300 disabled:opacity-40">
              {busy ? 'Salvando...' : 'Salvar marcação'}
            </button>
            {saved && <span className="text-slate-500">Salva em {new Date(saved.editedAt).toLocaleString()} • quadro #{saved.frameIndex}</span>}
          </div>
        </>
      )}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {notice && <p role="status" className="text-emerald-300">{notice}</p>}
    </section>
  );
};
