import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  THEME_STORAGE_KEY, oppositeThemeMode, readStoredThemeMode, resolveThemeMode, themeScopeClass, writeStoredThemeMode
} from '../src/theme/themeMode';
import { translate } from '../shared/i18n';

test('the saved theme wins; anything else is dark', () => {
  assert.equal(resolveThemeMode('light'), 'light');
  assert.equal(resolveThemeMode('dark'), 'dark');
  for (const bad of [null, undefined, '', 'LIGHT', 'auto', 'blue']) assert.equal(resolveThemeMode(bad), 'dark', String(bad));
  assert.equal(oppositeThemeMode('light'), 'dark');
  assert.equal(themeScopeClass('light'), 'vqc-theme-light');
});

test('storage that throws never breaks the page', () => {
  const store = new Map<string, string>();
  const ok = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  writeStoredThemeMode(ok, 'light');
  assert.equal(store.get(THEME_STORAGE_KEY), 'light');
  assert.equal(readStoredThemeMode(ok), 'light');
  assert.equal(readStoredThemeMode(null), 'dark');
  assert.equal(readStoredThemeMode({ getItem: () => { throw new Error('blocked'); } }), 'dark');
  assert.doesNotThrow(() => writeStoredThemeMode({ setItem: () => { throw new Error('blocked'); } }, 'light'));
});

test('both themes remap the neutral scale and the team accent keeps its contrast text', () => {
  const css = fs.readFileSync('src/index.css', 'utf8');
  assert.match(css, /:root\[data-theme="light"\], \.vqc-theme-light \{/);
  assert.match(css, /:root\[data-theme="dark"\], \.vqc-theme-dark \{/);
  for (const step of ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']) {
    assert.match(css, new RegExp('--color-slate-' + step + ': #[0-9a-f]{6};'), 'slate-' + step);
  }
  assert.match(css, /--color-white: #0a0a0a;/); // light: "white" text and tints become the dark ink
  assert.match(css, /\.team-themed \[class~="bg-cyan-500"\]/);
});

test('the new texts are translated', () => {
  for (const k of ['Appearance', 'Light', 'Dark']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
