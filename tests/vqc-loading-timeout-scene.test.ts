import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BrandLoading, gameClockLabel } from '../src/components/BrandLoading';
import { PixelFootballMascot } from '../src/components/copilot/PixelFootballMascot';
import { SCENE_CYCLE_MS, resetLoadingSceneForTests, sceneRemainingMs, sceneSeconds, useLoadingSceneHold } from '../src/components/loadingScene';

test('the scoreboard shows seconds as 0:SS and never leaves 0:00-0:59', () => {
  assert.deepEqual([5, 0, 12, -3, 99].map(gameClockLabel), ['0:05', '0:00', '0:12', '0:00', '0:59']);
});

test('the loading screen starts on a running clock, keeps the message and is decorative for screen readers', () => {
  resetLoadingSceneForTests();
  const html = renderToStaticMarkup(React.createElement(BrandLoading, { message: 'Loading your teams...' }));
  assert.match(html, /role="status"/);
  assert.match(html, /0:05/);
  assert.match(html, /Loading your teams\.\.\./);
  assert.match(html, /aria-hidden="true"[^>]*class="flex flex-col items-center gap-2"/);
  assert.doesNotMatch(html, /data-testid="mascot-timeout"/, 'the timeout sign only appears when the clock reaches zero');
});

test('the scene runs 5,4,3,2,1 and then holds 0:00 (the timeout) for 1.8 s, and one run is 5.3 s', () => {
  assert.equal(SCENE_CYCLE_MS, 5300);
  const at = (ms: number) => sceneSeconds(ms);
  assert.deepEqual([0, 699, 700, 1400, 2800, 3499, 3500, 5299, 5300, 6000].map(at), [5, 5, 4, 3, 1, 1, 0, 0, 5, 4]);
  assert.equal(sceneRemainingMs(1000), 4300);
  assert.equal(sceneRemainingMs(9999), 0);
});

function Probe({ loading }: { loading: boolean }) {
  return React.createElement('i', null, String(useLoadingSceneHold(loading)));
}
const holds = (loading: boolean) => renderToStaticMarkup(React.createElement(Probe, { loading })).includes('true');

test('even if the data arrives at once, the loading screen is held until the whole first run of the scene has played, and only once', () => {
  const realNow = Date.now;
  let t = 1_000_000;
  Date.now = () => t;
  try {
    resetLoadingSceneForTests();
    assert.equal(holds(false), false, 'nothing was ever shown: no hold');
    assert.equal(holds(true), true, 'a loading screen starts the clock');
    t += 100;
    assert.equal(holds(false), true, 'loaded after 0.1 s: still held, the clock was at 0:05');
    t += 3_000;
    assert.equal(holds(false), true, 'at 3.1 s the timeout has not been called yet');
    t += 2_100; // 5.2 s
    assert.equal(holds(false), true, 'the T is still up at 5.2 s');
    t += 200; // 5.4 s: the run is over
    assert.equal(holds(false), false, 'released once the run is complete');
    assert.equal(holds(true), false, 'a later loading (e.g. switching team) never holds again');
  } finally {
    Date.now = realNow;
    resetLoadingSceneForTests();
  }
});

test('the hold is an overlay on top of the app, so the app keeps loading underneath and the wait is the longer of the two, never the sum', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /const sceneOverlay = holdScene \? \(\s*<div className="fixed inset-0 z-\[100\]">/);
  assert.match(app, /<\/TeamContextProvider>\s*\{sceneOverlay\}/);
  assert.match(app, /if \(loading\) \{\s*return <BrandLoading message=\{t\('Verifying Firebase Authentication session\.\.\.'\)\} \/>;/, 'the session check shows the screen itself; only the hold after it is an overlay');
  assert.doesNotMatch(app, /if \(loading \|\| holdScene\)/, 'a screen that REPLACES the app while held would delay the teams request until the scene ended');
  const gate = app.slice(app.indexOf('const TeamAccessGate'), app.indexOf('function AuthenticatedWorkspace'));
  assert.doesNotMatch(gate, /useLoadingSceneHold/, 'the teams gate does not hold on its own');
});

test('the timeout mood draws the coach T with two gloves', () => {
  const html = renderToStaticMarkup(React.createElement(PixelFootballMascot, { mood: 'timeout' }));
  assert.match(html, /data-testid="mascot-timeout"/);
  assert.equal((html.match(/#F1C9A0/g) || []).length >= 2, true);
});
