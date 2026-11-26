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
  assert.doesNotMatch(src, /useAuth|user\.email/); // the menu itself reads no user; the phone header gets it as props
  const html = render('pt-BR');
  assert.ok(!html.includes('Sair'), 'sign out is not in the side menu');
  // inside the first scrolling <nav> (desktop), after the last menu item and before it closes
  const nav = html.slice(html.indexOf('aria-label="Menu desktop VQC"'), html.indexOf('</aside>'));
  assert.match(nav, /Idioma da interface/);
  assert.ok(nav.indexOf('Idioma da interface') > nav.indexOf('Equipe e comissão (RBAC)'), 'the language selector comes after the last menu item');
  assert.ok(nav.indexOf('Aparência') > nav.indexOf('Idioma da interface'), 'the light/dark switch follows the language selector');
});

test('the signed-in user is shown at the top of the page, above the content', () => {
  const app = read('src/App.tsx');
  assert.match(app, /<UserTopBar \/>/);
  assert.ok(app.indexOf('<UserTopBar />') < app.indexOf('<main'), 'the bar comes before the main content');
  const bar = read('src/components/UserTopBar.tsx');
  assert.match(bar, /signOut/);
  assert.match(bar, /user\.email/);
});

test('on the phone the user and sign out live in the header, so the extra top bar row is desktop only', () => {
  const bar = read('src/components/UserTopBar.tsx');
  assert.match(bar, /className="hidden h-14[^"]*lg:flex"/); // 14, not 10: the light/dark switch lives in this bar
  assert.match(read('src/App.tsx'), /userLabel=\{user\.displayName \|\| user\.email \|\| 'Coach'\}/);
  const html = renderToString(React.createElement(LocaleProvider, {
    fixedInitialLocale: 'pt-BR',
    children: React.createElement(Navigation, { activeTab: 'dashboard', onSelectTab: () => {}, userLabel: 'coach@x.test', onSignOut: () => {} })
  }));
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.match(header, /coach@x\.test/);
  assert.match(header, /aria-label="Sair"/);
  assert.match(header, /aria-label="Abrir todas as seções"|aria-label="[^"]*seç[^"]*"/);
});
