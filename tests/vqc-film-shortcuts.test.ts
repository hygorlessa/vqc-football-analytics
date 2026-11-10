/** Film Room keyboard shortcuts: pure logic only (key resolution, tap versus hold, neighbouring play, help coverage). No DOM, no video. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ArrowHold, FAST_SEEK_SECONDS, FAST_SPEED, FAST_TICK_MS, FILM_SHORTCUT_HELP, HOLD_MS, SLOW_STEP_MS, arrowOfCommand, neighborSnapId, resolveFilmKeyDown,
  type FilmKeyCommand
} from '../src/components/filmShortcuts';

const key = (k: string, extra: Record<string, boolean> = {}) => resolveFilmKeyDown({ key: k, ...extra });

test('each key maps to its command, letters in either case', () => {
  const expected: Array<[string, FilmKeyCommand]> = [
    ['n', 'NEXT_SNAP'], ['N', 'NEXT_SNAP'], ['p', 'PREV_SNAP'], ['P', 'PREV_SNAP'], ['t', 'MARK_T0'], ['T', 'MARK_T0'],
    [' ', 'PLAY_PAUSE'], ['Enter', 'CONFIRM_T0'], ['?', 'TOGGLE_HELP'],
    ['ArrowUp', 'ARROW_UP'], ['ArrowDown', 'ARROW_DOWN'], ['ArrowLeft', 'ARROW_LEFT'], ['ArrowRight', 'ARROW_RIGHT']
  ];
  for (const [k, command] of expected) assert.equal(key(k), command, k);
  assert.equal(key('x'), null);
  assert.equal(key('Escape'), null);
});

test('the help opens with the slash alone, with Shift+/ and with ?, but never while typing', () => {
  assert.equal(key('/'), 'TOGGLE_HELP', 'plain slash, also the numeric keypad divide key');
  assert.equal(key('/', { shiftKey: true }), 'TOGGLE_HELP');
  assert.equal(key('?'), 'TOGGLE_HELP');
  assert.equal(key('/', { editableTarget: true }), null, 'typing a slash in a field must not open it');
  assert.equal(key('/', { ctrlKey: true }), null);
});

test('typing, sliders and modifier combinations are never hijacked', () => {
  for (const k of ['n', 'p', 't', ' ', 'Enter', '?', 'ArrowDown', 'ArrowLeft']) {
    assert.equal(key(k, { editableTarget: true }), null, 'editable target: ' + k);
    assert.equal(key(k, { ctrlKey: true }), null, 'ctrl: ' + k);
    assert.equal(key(k, { metaKey: true }), null, 'meta: ' + k);
    assert.equal(key(k, { altKey: true }), null, 'alt: ' + k);
  }
  assert.equal(key('ArrowRight', { shiftKey: true }), null, 'Shift+arrow is left to the browser');
});

test('Space and Enter are left to a focused button or link; the other keys still work there', () => {
  assert.equal(key(' ', { interactiveTarget: true }), null);
  assert.equal(key('Enter', { interactiveTarget: true }), null);
  assert.equal(key('n', { interactiveTarget: true }), 'NEXT_SNAP');
  assert.equal(key('ArrowDown', { interactiveTarget: true }), 'ARROW_DOWN');
});

test('arrowOfCommand names the four arrows and nothing else', () => {
  assert.deepEqual(['ARROW_UP', 'ARROW_DOWN', 'ARROW_LEFT', 'ARROW_RIGHT'].map((c) => arrowOfCommand(c as FilmKeyCommand)), ['UP', 'DOWN', 'LEFT', 'RIGHT']);
  assert.equal(arrowOfCommand('MARK_T0'), null);
});

test('a short press is a tap', () => {
  const h = new ArrowHold();
  h.press('DOWN', 1000);
  assert.deepEqual(h.poll(1000 + HOLD_MS - 1), []);
  assert.deepEqual(h.release('DOWN', 1000 + HOLD_MS - 1), [{ type: 'TAP', arrow: 'DOWN' }]);
  assert.equal(h.isActive(), false);
});

test('holding starts once at the threshold and ends on release', () => {
  const h = new ArrowHold();
  h.press('RIGHT', 0);
  assert.deepEqual(h.poll(HOLD_MS), [{ type: 'HOLD_START', arrow: 'RIGHT' }]);
  assert.deepEqual(h.poll(HOLD_MS + 500), [], 'the start is announced once');
  assert.deepEqual(h.release('RIGHT', HOLD_MS + 900), [{ type: 'HOLD_END', arrow: 'RIGHT' }]);
  assert.equal(h.isActive(), false);
});

test('a release after the threshold is a hold even when no poll saw it', () => {
  const h = new ArrowHold();
  h.press('UP', 0);
  assert.deepEqual(h.release('UP', HOLD_MS + 10), [{ type: 'HOLD_START', arrow: 'UP' }, { type: 'HOLD_END', arrow: 'UP' }]);
});

test('operating-system auto-repeat and a second arrow are ignored while one is down', () => {
  const h = new ArrowHold();
  h.press('LEFT', 0);
  h.press('LEFT', 30); // auto-repeat
  h.press('RIGHT', 40); // another arrow
  assert.deepEqual(h.poll(HOLD_MS), [{ type: 'HOLD_START', arrow: 'LEFT' }]);
  assert.deepEqual(h.release('RIGHT', 300), [], 'releasing the ignored arrow does nothing');
  assert.deepEqual(h.release('LEFT', 400), [{ type: 'HOLD_END', arrow: 'LEFT' }]);
});

test('cancel (window lost focus) ends a hold but a pending tap just disappears', () => {
  const holding = new ArrowHold();
  holding.press('DOWN', 0);
  holding.poll(HOLD_MS);
  assert.deepEqual(holding.cancel(), [{ type: 'HOLD_END', arrow: 'DOWN' }]);
  const pending = new ArrowHold();
  pending.press('DOWN', 0);
  assert.deepEqual(pending.cancel(), []);
  assert.equal(pending.isActive(), false);
});

test('rates: 10 frames per second when stepping and 4x when seeking fast', () => {
  assert.equal(1000 / SLOW_STEP_MS, 10);
  assert.equal(FAST_SPEED, 4);
  assert.ok(Math.abs(FAST_SEEK_SECONDS - (FAST_SPEED * FAST_TICK_MS) / 1000) < 1e-12);
  assert.ok(Math.abs(FAST_SEEK_SECONDS / (FAST_TICK_MS / 1000) - FAST_SPEED) < 1e-9, 'seconds of video per second of real time');
});

test('neighbouring play: clamped at both ends, a missing current id starts at the first', () => {
  const snaps = [{ snapId: 'a' }, { snapId: 'b' }, { snapId: 'c' }];
  assert.equal(neighborSnapId(snaps, 'a', 1), 'b');
  assert.equal(neighborSnapId(snaps, 'b', -1), 'a');
  assert.equal(neighborSnapId(snaps, 'c', 1), null, 'no wrap-around at the end');
  assert.equal(neighborSnapId(snaps, 'a', -1), null, 'no wrap-around at the start');
  assert.equal(neighborSnapId(snaps, undefined, 1), 'a');
  assert.equal(neighborSnapId(snaps, 'gone', -1), 'a');
  assert.equal(neighborSnapId([], 'a', 1), null);
});

test('the help documents every command exactly once', () => {
  const all: FilmKeyCommand[] = ['NEXT_SNAP', 'PREV_SNAP', 'PLAY_PAUSE', 'MARK_T0', 'CONFIRM_T0', 'TOGGLE_HELP', 'ARROW_UP', 'ARROW_DOWN', 'ARROW_LEFT', 'ARROW_RIGHT'];
  const documented = FILM_SHORTCUT_HELP.flatMap((item) => item.commands);
  assert.deepEqual([...documented].sort(), [...all].sort());
  assert.equal(new Set(FILM_SHORTCUT_HELP.map((item) => item.keys)).size, FILM_SHORTCUT_HELP.length, 'no duplicated key label');
});
