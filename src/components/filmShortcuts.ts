/**
 * Keyboard shortcuts of the Film Room: pure logic, no React and no DOM (same idea as playDiagramTools.resolvePlayEditorShortcut).
 * The components call the SAME functions the on-screen buttons call; nothing here decides football meaning.
 */

/** A key held at least this long is a "hold"; a shorter press is a "tap". */
export const HOLD_MS = 250;
/** Holding Down or Up steps one frame per tick: 10 frames per second. */
export const SLOW_STEP_MS = 100;
/** Holding Left or Right seeks every tick by FAST_SPEED times the real time of the tick (a <video> cannot play backwards). */
export const FAST_TICK_MS = 50;
export const FAST_SPEED = 4;
export const FAST_SEEK_SECONDS = (FAST_SPEED * FAST_TICK_MS) / 1000;

export type FilmArrow = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
export type FilmKeyCommand =
  | 'NEXT_SNAP' | 'PREV_SNAP' | 'PLAY_PAUSE' | 'MARK_T0' | 'CONFIRM_T0' | 'TOGGLE_HELP'
  | 'ARROW_UP' | 'ARROW_DOWN' | 'ARROW_LEFT' | 'ARROW_RIGHT';

const ARROW_OF: Partial<Record<FilmKeyCommand, FilmArrow>> = {
  ARROW_UP: 'UP', ARROW_DOWN: 'DOWN', ARROW_LEFT: 'LEFT', ARROW_RIGHT: 'RIGHT'
};
export const arrowOfCommand = (command: FilmKeyCommand): FilmArrow | null => ARROW_OF[command] ?? null;

/**
 * Which command, if any, does this key press mean?
 * `editableTarget`: focus is in a text field, select, slider or similar (typing and native arrows must keep working).
 * `interactiveTarget`: focus is on a button or link (Space and Enter already activate it natively).
 * The command is returned for repeated key events too; the caller ignores the repeat for everything except the arrows.
 */
export function resolveFilmKeyDown(input: {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  editableTarget?: boolean;
  interactiveTarget?: boolean;
}): FilmKeyCommand | null {
  if (input.editableTarget || input.ctrlKey || input.metaKey || input.altKey) return null;
  switch (input.key) {
    case 'ArrowUp': return input.shiftKey ? null : 'ARROW_UP';
    case 'ArrowDown': return input.shiftKey ? null : 'ARROW_DOWN';
    case 'ArrowLeft': return input.shiftKey ? null : 'ARROW_LEFT';
    case 'ArrowRight': return input.shiftKey ? null : 'ARROW_RIGHT';
    case ' ': return input.interactiveTarget ? null : 'PLAY_PAUSE';
    case 'Enter': return input.interactiveTarget ? null : 'CONFIRM_T0';
    // The slash alone (also the numeric keypad's divide key) opens the help, no Shift needed; ? and Shift+/ keep working.
    case '/':
    case '?': return 'TOGGLE_HELP';
    default: break;
  }
  switch (input.key.toLowerCase()) {
    case 'n': return 'NEXT_SNAP';
    case 'p': return 'PREV_SNAP';
    case 't': return 'MARK_T0';
    default: return null;
  }
}

export type ArrowGestureEvent =
  | { type: 'TAP'; arrow: FilmArrow }
  | { type: 'HOLD_START'; arrow: FilmArrow }
  | { type: 'HOLD_END'; arrow: FilmArrow };

/**
 * Tap versus hold for the arrow keys, with an injected clock so it is testable. One arrow at a time; the operating system's key
 * auto-repeat is ignored (press() on an arrow already down does nothing), so the rate is ours, not the keyboard's.
 */
export class ArrowHold {
  private active: { arrow: FilmArrow; since: number; holding: boolean } | null = null;
  constructor(private readonly holdMs: number = HOLD_MS) {}

  isActive(): boolean { return this.active !== null; }

  press(arrow: FilmArrow, now: number): void {
    if (this.active) return;
    this.active = { arrow, since: now, holding: false };
  }

  /** Call regularly while a key is down: the hold starts once, when the threshold is reached. */
  poll(now: number): ArrowGestureEvent[] {
    const a = this.active;
    if (!a || a.holding || now - a.since < this.holdMs) return [];
    a.holding = true;
    return [{ type: 'HOLD_START', arrow: a.arrow }];
  }

  release(arrow: FilmArrow, now: number): ArrowGestureEvent[] {
    const a = this.active;
    if (!a || a.arrow !== arrow) return [];
    // A release after the threshold is a hold even if no poll saw it (a slow timer must not turn a hold into a tap).
    const events: ArrowGestureEvent[] = a.holding || now - a.since >= this.holdMs
      ? [...(a.holding ? [] : [{ type: 'HOLD_START' as const, arrow }]), { type: 'HOLD_END', arrow }]
      : [{ type: 'TAP', arrow }];
    this.active = null;
    return events;
  }

  /** Window lost focus or the page was hidden: the key-up will never arrive. */
  cancel(): ArrowGestureEvent[] {
    const a = this.active;
    this.active = null;
    return a && a.holding ? [{ type: 'HOLD_END', arrow: a.arrow }] : [];
  }
}

/** The neighbouring play in the strip order, clamped at both ends (no wrap-around). null when nothing would change. */
export function neighborSnapId(snaps: ReadonlyArray<{ snapId: string }>, currentId: string | undefined, delta: 1 | -1): string | null {
  if (!snaps.length) return null;
  const index = snaps.findIndex((s) => s.snapId === currentId);
  const target = index < 0 ? 0 : Math.max(0, Math.min(snaps.length - 1, index + delta));
  const id = snaps[target].snapId;
  return id === currentId ? null : id;
}

/** One source for the help panel and for the tests: every command is documented here. */
export const FILM_SHORTCUT_HELP: ReadonlyArray<{ commands: FilmKeyCommand[]; keys: string; action: string }> = [
  { commands: ['NEXT_SNAP'], keys: 'N', action: 'Próxima jogada' },
  { commands: ['PREV_SNAP'], keys: 'P', action: 'Jogada anterior' },
  { commands: ['PLAY_PAUSE'], keys: 'Espaço', action: 'Tocar ou pausar' },
  { commands: ['ARROW_DOWN'], keys: '↓', action: 'Tocar: pausa. Segurar: avança quadro a quadro (10 por segundo)' },
  { commands: ['ARROW_UP'], keys: '↑', action: 'Tocar: volta ao início e fica pausado. Segurar: volta quadro a quadro' },
  { commands: ['ARROW_RIGHT'], keys: '→ (segurar)', action: 'Avança em alta velocidade (4×); ao soltar, fica pausado' },
  { commands: ['ARROW_LEFT'], keys: '← (segurar)', action: 'Retrocede em alta velocidade (4×); ao soltar, fica pausado' },
  { commands: ['MARK_T0'], keys: 'T', action: 'Marcar o T=0 no cursor (se já estiver nele, só confirma)' },
  { commands: ['CONFIRM_T0'], keys: 'Enter', action: 'Confirmar o T=0 existente' },
  { commands: ['TOGGLE_HELP'], keys: '/', action: 'Mostrar ou esconder esta ajuda (também funciona com ?)' }
];
