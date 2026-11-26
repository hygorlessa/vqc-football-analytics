import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { translate } from '../shared/i18n';
import { computeFirstSteps, readGuideDismissed, writeGuideDismissed, FIRST_STEPS_DISMISSED_KEY } from '../src/utils/firstSteps';
import { BrandLoading } from '../src/components/BrandLoading';
import { Skeleton } from '../src/components/ui';

const read = (f: string) => fs.readFileSync(f, 'utf8');
const snap = (extra: Record<string, unknown>) => ({ qcStatus: 'UPLOADED', segmentationStatus: 'UNCONFIRMED', ...extra }) as never;

test('a step is done only when the data proves it', () => {
  const none = computeFirstSteps({ games: [], snaps: [], tendencies: [], vulnerabilities: [] });
  assert.deepEqual(none.map((s) => s.done), [false, false, false, false, false]);
  assert.deepEqual(none.map((s) => s.id), ['upload', 'snapMoment', 'audit', 'qc', 'plan']);

  const some = computeFirstSteps({
    games: [{ totalClips: 3, totalSnaps: 0 }],
    snaps: [snap({ segmentationStatus: 'COACH_CONFIRMED' }), snap({ qcStatus: 'VALIDATED' })],
    tendencies: [{ strength: 'TENDENCY CANDIDATE' }],
    vulnerabilities: [{ priority: 'WATCH LIST' }]
  } as never);
  assert.equal(some.find((s) => s.id === 'upload')?.done, true);
  assert.equal(some.find((s) => s.id === 'snapMoment')?.done, true);
  assert.equal(some.find((s) => s.id === 'qc')?.done, true);
  assert.equal(some.find((s) => s.id === 'plan')?.done, false, 'a candidate tendency or a watch-list target is not a game plan');

  const plan = computeFirstSteps({ games: [], snaps: [], tendencies: [{ strength: 'STRONG TENDENCY' }], vulnerabilities: [] } as never);
  assert.equal(plan.find((s) => s.id === 'plan')?.done, true);
});

test('hiding the guide is remembered, and a blocked storage never breaks the page', () => {
  const data = new Map<string, string>();
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  assert.equal(readGuideDismissed(store), false);
  writeGuideDismissed(store);
  assert.equal(data.get(FIRST_STEPS_DISMISSED_KEY), '1');
  assert.equal(readGuideDismissed(store), true);
  assert.equal(readGuideDismissed(null), false);
  assert.doesNotThrow(() => writeGuideDismissed({ setItem: () => { throw new Error('blocked'); } }));
  assert.equal(readGuideDismissed({ getItem: () => { throw new Error('blocked'); } }), false);
});

test('the dashboard shows the guide only until it is done or hidden, and no longer gives half the screen to an empty tendencies card', () => {
  const src = read('src/pages/Dashboard.tsx');
  assert.match(src, /const showGuide = !guideDismissed && stepsDone < firstSteps\.length;/);
  assert.match(src, /const showTendencies = tendencies\.length > 0;/);
  assert.match(src, /grid gap-6 \$\{showTendencies \? 'lg:grid-cols-2' : ''\}/);
  assert.match(src, /\{showTendencies && \(/);
  assert.match(src, /\{!showTendencies && \(/);
  assert.match(src, /<Skeleton className="h-32 w-full" \/>/);
  assert.doesNotMatch(src, /animate-spin/);
});

test('the waiting screens: brand and message for the whole app, grey blocks for the dashboard', () => {
  const brand = renderToStaticMarkup(React.createElement(BrandLoading, { message: 'Loading your teams...' }));
  assert.match(brand, /role="status"/);
  assert.match(brand, /Coach Pigskin/, 'the mascot stands in the place of the old VQC square');
  assert.doesNotMatch(brand, />VQC</);
  assert.match(brand, /Loading your teams\.\.\./);
  assert.match(renderToStaticMarkup(React.createElement(Skeleton, { className: 'h-4' })), /aria-hidden="true"[^>]*class="animate-pulse/);
  const app = read('src/App.tsx');
  assert.match(app, /<TranslatedBrandLoading messageKey="Loading your teams\.\.\." \/>/);
  assert.match(app, /<BrandLoading message=\{t\('Verifying Firebase Authentication session\.\.\.'\)\} \/>/);
  assert.match(read('src/index.css'), /prefers-reduced-motion: reduce\) \{ \.animate-pulse/);
});

test('the new texts are translated', () => {
  for (const k of ['Loading your teams...', 'First steps', 'Hide this guide', '{n} of {total} done', 'Upload your first film', 'Go to games', 'Open QC queue', 'Done', 'To do', 'Next']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
