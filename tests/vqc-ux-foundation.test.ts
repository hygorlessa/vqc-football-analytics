import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { Navigation } from '../src/components/Navigation';
import { LocaleProvider } from '../src/i18n/LocaleContext';
import { Badge, ProgressBar, StatCard, EmptyState, Button } from '../src/components/ui';
import { translate } from '../shared/i18n';

const render = (locale: 'pt-BR' | 'en-US' | 'es-MX') =>
  renderToString(React.createElement(LocaleProvider, { fixedInitialLocale: locale, children: React.createElement(Navigation, { activeTab: 'games', onSelectTab: () => {} }) }));

test('the menu is grouped by what the coach is doing, in the three languages', () => {
  const expected = {
    'pt-BR': ['Visão geral', 'Filme', 'Análise', 'Plano de jogo', 'Sistema'],
    'en-US': ['Overview', 'Film', 'Analysis', 'Game plan', 'System'],
    'es-MX': ['Resumen', 'Video', 'Análisis', 'Plan de juego', 'Sistema']
  } as const;
  for (const [locale, labels] of Object.entries(expected)) {
    const html = render(locale as 'pt-BR');
    const order = labels.map((l) => html.indexOf(`>${l}</div>`));
    assert.ok(order.every((i) => i > 0), `${locale}: ${labels.join(',')} -> ${order.join(',')}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order, `${locale}: groups in order`);
  }
});

test('every menu entry belongs to exactly one group and the current page is marked', () => {
  const src = fs.readFileSync('src/components/Navigation.tsx', 'utf8');
  const tabs = [...src.matchAll(/\{tab:'([a-z-]+)',label:/g)].map((m) => m[1]);
  const grouped = [...(src.match(/const groups[\s\S]*?\];/)?.[0] ?? '').matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).filter((x) => tabs.includes(x));
  assert.deepEqual([...grouped].sort(), [...tabs].sort());
  assert.equal(new Set(grouped).size, grouped.length);
  assert.match(render('en-US'), /aria-current="page"/);
});

test('design pieces: progress is clamped and labelled, tone drives colour, info tips are keyboard reachable', () => {
  const bar = (v: number) => renderToStaticMarkup(React.createElement(ProgressBar, { value: v, label: 'x' }));
  assert.match(bar(150), /aria-valuenow="100"/);
  assert.match(bar(-5), /aria-valuenow="0"/);
  assert.match(bar(NaN), /aria-valuenow="0"/);
  assert.match(renderToStaticMarkup(React.createElement(ProgressBar, { value: 40, tone: 'success' })), /bg-emerald-400/);
  assert.match(renderToStaticMarkup(React.createElement(Badge, { tone: 'danger', children: 'x' })), /rose/);
  const stat = renderToStaticMarkup(React.createElement(StatCard, { label: 'L', value: 3, icon: React.createElement('span'), info: 'Explain it' }));
  assert.match(stat, /tabindex="0"/);
  assert.match(stat, /aria-label="Explain it"/);
  assert.match(renderToStaticMarkup(React.createElement(EmptyState, { title: 'Nothing', hint: 'Add one' })), /Add one/);
  assert.match(renderToStaticMarkup(React.createElement(Button, { variant: 'primary' }, 'Go')), /whitespace-nowrap/);
});

test('every text of the new dashboard is translated to Portuguese and Spanish', () => {
  const src = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');
  const keys = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(keys.length > 30);
  const sameInSpanish = new Set(['See all', 'Open Film Room', 'Fully validated']);
  for (const k of keys) {
    assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    if (!sameInSpanish.has(k)) assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
});

test('the interface font is sans with tabular numbers, and motion respects the system preference', () => {
  const css = fs.readFileSync('src/index.css', 'utf8');
  assert.match(css, /--font-mono: var\(--font-sans\)/);
  assert.match(css, /font-variant-numeric: tabular-nums/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /:focus-visible/);
});
