import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

test('every text of the calendar screen is translated to Portuguese and Spanish', () => {
  const src = fs.readFileSync('src/pages/CalendarView.tsx', 'utf8');
  const keys = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(keys.length > 30);
  const sameInSpanish = new Set(['Neutral', 'Edit', 'Cancel', 'Tie', 'Loss']);
  for (const k of keys) {
    assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    if (!sameInSpanish.has(k)) assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
});

test('every text of the start page is translated to Portuguese and Spanish, and it is the first screen after login', () => {
  const src = fs.readFileSync('src/pages/Home.tsx', 'utf8');
  const keys = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(keys.length > 20);
  const sameInSpanish = new Set(['Last result', 'Tie', 'Loss', 'Open scout', 'Season {season}']);
  for (const k of [...keys, 'Start']) {
    assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    if (!sameInSpanish.has(k)) assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /useState<AppTab>\('home'\)/);
  assert.match(app, /activeTab === 'home' && \(/);
  // the hero stays a fixed dark band in both themes: its text never uses the themable white
  assert.doesNotMatch(src.slice(src.indexOf('<section'), src.indexOf('</section>')), /text-white|border-white|bg-white/);
});

test('the calendar is a menu entry under Overview and has its own route', () => {
  const nav = fs.readFileSync('src/components/Navigation.tsx', 'utf8');
  assert.match(nav, /tabs:\['home','dashboard','calendar'\]/);
  assert.match(nav, /\{tab:'calendar',label:'Calendar'/);
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /activeTab === 'calendar' && <CalendarView/);
  const api = fs.readFileSync('server/routes/api.ts', 'utf8');
  for (const route of ["router.get('/calendar'", "router.post('/calendar'", "router.patch('/calendar/:id'", "router.delete('/calendar/:id'"]) {
    assert.ok(api.includes(route), route);
  }
});
