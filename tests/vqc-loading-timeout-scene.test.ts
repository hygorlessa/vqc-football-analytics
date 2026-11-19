import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BrandLoading, gameClockLabel } from '../src/components/BrandLoading';
import { PixelFootballMascot } from '../src/components/copilot/PixelFootballMascot';

test('the scoreboard shows seconds as 0:SS and never leaves 0:00-0:59', () => {
  assert.deepEqual([5, 0, 12, -3, 99].map(gameClockLabel), ['0:05', '0:00', '0:12', '0:00', '0:59']);
});

test('the loading screen starts on a running clock, keeps the message and is decorative for screen readers', () => {
  const html = renderToStaticMarkup(React.createElement(BrandLoading, { message: 'Loading your teams...' }));
  assert.match(html, /role="status"/);
  assert.match(html, /0:05/);
  assert.match(html, /Loading your teams\.\.\./);
  assert.match(html, /aria-hidden="true"[^>]*class="flex flex-col items-center gap-2"/);
  assert.doesNotMatch(html, /data-testid="mascot-timeout"/, 'the timeout sign only appears when the clock reaches zero');
});

test('the timeout mood draws the coach T with two gloves', () => {
  const html = renderToStaticMarkup(React.createElement(PixelFootballMascot, { mood: 'timeout' }));
  assert.match(html, /data-testid="mascot-timeout"/);
  assert.equal((html.match(/#F1C9A0/g) || []).length >= 2, true);
});
