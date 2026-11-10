import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Navigation } from '../src/components/Navigation';
import { LocaleProvider } from '../src/i18n/LocaleContext';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const render = (locale: 'pt-BR' | 'en-US' | 'es-MX') =>
  renderToString(React.createElement(LocaleProvider, { fixedInitialLocale: locale, children: React.createElement(Navigation, { activeTab: 'dashboard', onSelectTab: () => {} }) }));

test('the side menu no longer lists cost and tokens', () => {
  for (const [locale, label] of [['pt-BR', 'Custos e tokens'], ['en-US', 'Cost &amp; Token Intelligence'], ['es-MX', 'Costos y tokens']] as const) {
    assert.ok(!render(locale).includes(label), `${locale} still lists ${label}`);
  }
  assert.doesNotMatch(read('src/components/Navigation.tsx'), /cost-intelligence'\s*,\s*label/);
});

test('the side menu has no user card or sign-out; the language selector sits inside the scrolling nav', () => {
  const src = read('src/components/Navigation.tsx');
  assert.doesNotMatch(src, /signOut|useAuth|LogOut/);
  const html = render('pt-BR');
  assert.ok(!html.includes('Sair'), 'sign out is not in the side menu');
  // inside the first scrolling <nav> (desktop), after the last menu item and before it closes
  const nav = html.slice(html.indexOf('aria-label="Menu desktop VQC"'), html.indexOf('</aside>'));
  assert.match(nav, /Idioma da interface/);
  assert.ok(nav.indexOf('Idioma da interface') > nav.lastIndexOf('<button'), 'the language selector comes after the last menu item');
});

test('the signed-in user is shown at the top of the page, above the content', () => {
  const app = read('src/App.tsx');
  assert.match(app, /<UserTopBar \/>/);
  assert.ok(app.indexOf('<UserTopBar />') < app.indexOf('<main'), 'the bar comes before the main content');
  const bar = read('src/components/UserTopBar.tsx');
  assert.match(bar, /signOut/);
  assert.match(bar, /user\.email/);
});
