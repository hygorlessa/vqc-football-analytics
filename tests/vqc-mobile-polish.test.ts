import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToString, renderToStaticMarkup } from 'react-dom/server';
import { Navigation } from '../src/components/Navigation';
import { LocaleProvider } from '../src/i18n/LocaleContext';
import { Button, StatCard, ActionMenu } from '../src/components/ui';

const read = (f: string) => fs.readFileSync(f, 'utf8');
const nav = (locale: 'pt-BR' | 'en-US' | 'es-MX') =>
  renderToString(React.createElement(LocaleProvider, {
    fixedInitialLocale: locale,
    children: React.createElement(Navigation, { activeTab: 'games', onSelectTab: () => {}, userLabel: 'coach@x.test', onSignOut: () => {} })
  }));

test('the phone tab bar speaks the interface language', () => {
  const bar = (html: string) => html.slice(html.indexOf('aria-label="Navegação rápida móvel"') >= 0 ? html.indexOf('aria-label="Navegação rápida móvel"') : html.indexOf('<nav aria-label', html.indexOf('</aside>')));
  const pt = bar(nav('pt-BR'));
  for (const label of ['Visão geral', 'Filmes', 'Scout', 'QC']) assert.ok(pt.includes(`>${label}</span>`), `pt: ${label}`);
  assert.ok(!pt.includes('>Home</span>') && !pt.includes('>Film</span>'));
  const en = bar(nav('en-US'));
  for (const label of ['Overview', 'Films']) assert.ok(en.includes(`>${label}</span>`), `en: ${label}`);
});

test('the phone header shows the app and the coach, not the title the page already shows', () => {
  const html = nav('pt-BR');
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.match(header, /Virtual QC/);
  assert.match(header, /coach@x\.test/);
  assert.doesNotMatch(header, /Jogos e vídeos/);
  assert.doesNotMatch(read('src/components/Navigation.tsx'), /\{t\(labelFor\(activeTab\)\)\}<\/span>\s*<\/span>\s*<\/span>\s*<span className="flex shrink-0/);
});

test('touch targets are 44 px on phones and 40 px from the small breakpoint up', () => {
  assert.match(renderToStaticMarkup(React.createElement(Button, {}, 'x')), /min-h-11[^"]*sm:min-h-10/);
  assert.match(renderToStaticMarkup(React.createElement(ActionMenu, { label: 'menu', items: [{ key: 'a', label: 'A', onClick: () => {} }] })), /h-11 w-11[^"]*sm:h-10 sm:w-10/);
  const tip = read('src/components/copilot/CoachTip.tsx');
  assert.match(tip, /min-h-11[^"]*sm:min-h-9/);
  assert.match(tip, /h-11 w-11[^"]*sm:h-9 sm:w-9/);
  // no page shrinks a shared Button below that again
  for (const f of ['src/pages/Dashboard.tsx', 'src/pages/Games.tsx']) assert.doesNotMatch(read(f), /<Button[^>]*className="[^"]*min-h-9/, f);
});

test('the dashboard numbers sit two by two on a phone and the cards stay compact', () => {
  assert.match(read('src/pages/Dashboard.tsx'), /grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4/);
  const stat = renderToStaticMarkup(React.createElement(StatCard, { label: 'Plays analyzed', value: 76, hint: 'x', icon: React.createElement('span') }));
  assert.match(stat, /p-4[^"]*sm:p-6/); // the 2026-11 redesign gave cards rounder corners and a little more air
  assert.match(stat, /text-2xl[^"]*sm:text-3xl/);
  assert.match(stat, /min-w-0/);
});
