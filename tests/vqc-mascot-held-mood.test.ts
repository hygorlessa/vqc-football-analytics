import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MOOD_MIN_HOLD_MS, nextMood } from '../src/components/copilot/heldMood';
import { PixelFootballMascot, type MascotMood } from '../src/components/copilot/PixelFootballMascot';

const html = (mood: MascotMood) => renderToStaticMarkup(React.createElement(PixelFootballMascot, { mood }));

test('a pose is kept on screen for its minimum time before the next one replaces it', () => {
  // puzzled has been visible 500 ms: the new pose waits for the rest of its hold
  assert.deepEqual(nextMood('puzzled', 1000, 'idle', 1500), { mood: 'puzzled', waitMs: MOOD_MIN_HOLD_MS.puzzled - 500 });
  // once the hold is over the change is immediate
  assert.deepEqual(nextMood('puzzled', 1000, 'idle', 1000 + MOOD_MIN_HOLD_MS.puzzled), { mood: 'idle', waitMs: 0 });
  // idle has no hold, so anything can replace it at once
  assert.deepEqual(nextMood('idle', 1000, 'writing', 1001), { mood: 'writing', waitMs: 0 });
  // same pose: nothing to do
  assert.deepEqual(nextMood('writing', 1000, 'writing', 1001), { mood: 'writing', waitMs: 0 });
});

test('every non-idle pose is held long enough to be seen, and reactions longest', () => {
  for (const [m, ms] of Object.entries(MOOD_MIN_HOLD_MS)) if (m !== 'idle') assert.ok(ms >= 1400, m);
  assert.ok(MOOD_MIN_HOLD_MS.puzzled > MOOD_MIN_HOLD_MS.writing);
  assert.ok(MOOD_MIN_HOLD_MS.celebrating > MOOD_MIN_HOLD_MS.thinking);
});

test('login poses: hands cover the eyes, one eye peeks, a key for recovery', () => {
  assert.ok(html('hiding').includes('data-testid="mascot-hands"'));
  assert.ok(!html('hiding').includes('<g class="vqc-look">'), 'the eyes are hidden behind the gloves');
  assert.ok(html('peeking').includes('data-testid="mascot-peek"') && html('peeking').includes('<g class="vqc-look">'));
  assert.ok(html('key').includes('data-testid="mascot-key"'));
  for (const other of ['idle', 'writing', 'thinking'] as const) {
    assert.ok(!html(other).includes('mascot-hands') && !html(other).includes('mascot-key') && !html(other).includes('mascot-peek'), other);
  }
});
