import { MutableRefObject, useEffect } from 'react';
import {
  ArrowGestureEvent, ArrowHold, FAST_SEEK_SECONDS, FAST_TICK_MS, FilmArrow, SLOW_STEP_MS, arrowOfCommand, resolveFilmKeyDown
} from './filmShortcuts';

/** What the keys do in the player. Each member is the function the on-screen button already uses (see FilmPlayer). */
export interface FilmPlayerShortcutActions {
  /** The real video is loaded and playable; without it playback keys are left to the browser (page scroll, etc.). */
  enabled: boolean;
  togglePlay(): void;
  pause(): void;
  /** Back to the start of the clip, paused. */
  restartPaused(): void;
  /** One frame forward or back. */
  step(forward: boolean): void;
  seekBy(seconds: number): void;
  markT0(): void;
  confirmT0(): void;
  canConfirmT0(): boolean;
}

/** Where is the focus: typing and native arrow/space behaviour must not be hijacked. */
export function shortcutTargetFlags(target: EventTarget | null): { editableTarget: boolean; interactiveTarget: boolean } {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) return { editableTarget: false, interactiveTarget: false };
  return {
    editableTarget: el.isContentEditable ||
      Boolean(el.closest('input, textarea, select, [contenteditable="true"], [role="slider"], [role="listbox"], [role="textbox"]')),
    interactiveTarget: Boolean(el.closest('button, a[href], [role="button"], summary'))
  };
}

const PLAYER_COMMANDS = new Set(['PLAY_PAUSE', 'MARK_T0', 'CONFIRM_T0', 'ARROW_UP', 'ARROW_DOWN', 'ARROW_LEFT', 'ARROW_RIGHT']);

export function useFilmPlayerShortcuts(actions: MutableRefObject<FilmPlayerShortcutActions>): void {
  useEffect(() => {
    const hold = new ArrowHold();
    let pollTimer: number | undefined;
    let runner: number | undefined;

    const stopPolling = () => { if (pollTimer !== undefined) { window.clearInterval(pollTimer); pollTimer = undefined; } };
    const stopRunner = () => { if (runner !== undefined) { window.clearInterval(runner); runner = undefined; } };

    const startRunner = (arrow: FilmArrow) => {
      if (!actions.current.enabled) return;
      actions.current.pause(); // every hold ends paused, so the coach can land on the exact frame
      const slow = arrow === 'DOWN' || arrow === 'UP';
      const tick = () => {
        const a = actions.current;
        if (arrow === 'DOWN') a.step(true);
        else if (arrow === 'UP') a.step(false);
        else a.seekBy(arrow === 'RIGHT' ? FAST_SEEK_SECONDS : -FAST_SEEK_SECONDS);
      };
      stopRunner();
      tick();
      runner = window.setInterval(tick, slow ? SLOW_STEP_MS : FAST_TICK_MS);
    };

    const apply = (events: ArrowGestureEvent[]) => {
      for (const event of events) {
        if (event.type === 'HOLD_START') startRunner(event.arrow);
        else if (event.type === 'HOLD_END') stopRunner();
        else if (actions.current.enabled) { // TAP
          if (event.arrow === 'DOWN') actions.current.pause();
          else if (event.arrow === 'UP') actions.current.restartPaused();
          // Left and Right do something only when held.
        }
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const command = resolveFilmKeyDown({
        key: event.key, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey,
        ...shortcutTargetFlags(event.target)
      });
      if (!command || !PLAYER_COMMANDS.has(command)) return;
      const a = actions.current;
      const arrow = arrowOfCommand(command);
      if (command === 'PLAY_PAUSE' || arrow) {
        if (!a.enabled) return;
        event.preventDefault();
        if (event.repeat) return;
        if (arrow) {
          hold.press(arrow, performance.now());
          if (pollTimer === undefined) pollTimer = window.setInterval(() => apply(hold.poll(performance.now())), 50);
        } else {
          a.togglePlay();
        }
        return;
      }
      event.preventDefault();
      if (event.repeat) return; // a held T or Enter must not save again and again
      if (command === 'MARK_T0') a.markT0();
      else if (command === 'CONFIRM_T0' && a.canConfirmT0()) a.confirmT0();
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const arrow = ({ ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT' } as const)[event.key as 'ArrowUp'];
      if (!arrow) return;
      apply(hold.release(arrow, performance.now()));
      if (!hold.isActive()) stopPolling();
    };

    // The key-up never arrives when the window loses focus: stop whatever is running.
    const cancelAll = () => { apply(hold.cancel()); stopRunner(); stopPolling(); };
    const onVisibility = () => { if (document.hidden) cancelAll(); };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', cancelAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', cancelAll);
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAll();
    };
  }, [actions]);
}
