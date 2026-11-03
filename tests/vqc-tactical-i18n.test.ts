import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { translate } from '../shared/i18n';
import { TacticalField2D } from '../src/components/field/TacticalField2D';
import { LocaleProvider } from '../src/i18n/LocaleContext';
import { playbookSourcePairs } from '../shared/i18nPlaybook';
import { tacticalSourcePairs } from '../shared/i18nTactical';

const SOURCE = readFileSync(new URL('../src/components/field/TacticalField2D.tsx', import.meta.url), 'utf8');
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const CATALOG = new Set(tacticalSourcePairs.map(([pt]) => pt));
// Heuristic for "this value is Portuguese": accented letters or common Portuguese function words.
const PORTUGUESE = /[ãõçáéíóúâêô]|\b(?:no|na|do|da|de|dos|das|lado|fora|ombro|miolo|alavanca|esquerd[oa]|direit[oa]|forte|fraco|fraca|borda|ponto|zona|terço|metade|rota|atrás|sobre|contra|com|sem|para|por|ou|em)\b/i;

test('tactical field catalog (pt-BR source, en-US, es-MX)', async (t) => {
  await t.test('every pair is complete, unique and keeps placeholders in all languages', () => {
    const seen = new Set<string>();
    for (const [pt, en, es] of tacticalSourcePairs) {
      assert.ok(pt.trim() && en.trim() && es.trim(), `empty translation for "${pt}"`);
      assert.ok(!seen.has(pt), `duplicate source "${pt}"`);
      seen.add(pt);
      assert.deepEqual(placeholders(en), placeholders(pt), `placeholders differ (en) for "${pt}"`);
      assert.deepEqual(placeholders(es), placeholders(pt), `placeholders differ (es) for "${pt}"`);
    }
  });

  await t.test('translate: pt-BR keeps the text, en-US and es-MX use the pair', () => {
    const key = 'Rota vertical limpando o CB1';
    assert.equal(translate('pt-BR', key), key);
    assert.equal(translate('en-US', key), 'Vertical route clearing CB1');
    assert.equal(translate('es-MX', key), 'Ruta vertical limpiando al CB1');
  });

  await t.test('every literal passed to tr() in the field has a catalog entry', () => {
    const own = new Set([...CATALOG, ...playbookSourcePairs.map(([pt]) => pt)]);
    for (const match of SOURCE.matchAll(/\btr\('((?:[^'\\]|\\.)*)'\)/g)) {
      const literal = match[1].replace(/\\'/g, "'");
      assert.ok(own.has(literal) || /^[A-Za-z]/.test(literal) === false, `tr('${literal}') has no tactical catalog entry`);
    }
  });

  await t.test('no title / aria-label / placeholder attribute in the field is hard-coded Portuguese', () => {
    const offenders: string[] = [];
    for (const m of SOURCE.matchAll(/\b(?:title|aria-label|placeholder)="([^"{}]+)"/g)) {
      if (PORTUGUESE.test(m[1])) offenders.push(m[1]);
    }
    assert.deepEqual(offenders, []);
  });

  await t.test('the field renders in English and Spanish when the locale says so', () => {
    const field = (locale: 'en-US' | 'es-MX' | 'pt-BR') => renderToString(
      React.createElement(LocaleProvider, { fixedInitialLocale: locale, children: React.createElement(TacticalField2D as React.ComponentType<Record<string, unknown>>, {}) }));
    const en = field('en-US'), es = field('es-MX'), pt = field('pt-BR');
    assert.match(pt, /Zonas de Cobertura/);
    assert.match(en, /Coverage Zones/);
    assert.ok(!en.includes('Zonas de Cobertura'));
    assert.match(es, /Zonas de Cobertura/); // same word in Spanish
    assert.match(es, /Campo Táctico 2D/);
    assert.ok(!es.includes('Campinho Tático 2D'));
  });

  await t.test('every Portuguese coaching/alignment value in the field data has a catalog entry', () => {
    const missing: string[] = [];
    const keyed = /\b(?:alignment|responsibility|strategy|coachingBadge|conflictedDefender|target|instruction)\s*:\s*((?:'(?:[^'\\]|\\.)*'|\s|\?|:|isLeft|isBear|isStrong|isWeak)+)/g;
    for (const match of SOURCE.matchAll(keyed)) {
      for (const lit of match[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)) {
        const value = lit[1].replace(/\\'/g, "'");
        if (PORTUGUESE.test(value) && !CATALOG.has(value)) missing.push(value);
      }
    }
    assert.deepEqual([...new Set(missing)], [], 'Portuguese values without a catalog entry');
  });
});
