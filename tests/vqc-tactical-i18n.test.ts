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

  await t.test('no visible JSX text in the field is raw Portuguese (the attribute scan alone missed these)', () => {
    const words = /\b(?:Movimento|Homens|Auditado|Conceito|Esquema|Bloqueadores|Defensores|Verificado|Completo|Recomendado|Zonas|Caixa|Como Explorar|Tracking Temporal|atletas movidos|rotas ajustadas)\b/;
    const offenders = SOURCE.split('\n')
      .map((line, index) => ({ line: line.trim(), number: index + 1 }))
      .filter(({ line }) => words.test(line) && !/tr\(/.test(line) && !/^(\/\/|\/\*|\*|\{\/\*)/.test(line) && !/^\s*(?:\w+|'[^']*')\s*:/.test(line))
      .map(({ line, number }) => `${number}: ${line.slice(0, 80)}`);
    assert.deepEqual(offenders, []);
  });

  await t.test('the conflict and gap-matrix analysis never builds Portuguese text outside tr()/fill()', () => {
    const start = SOURCE.indexOf('OPÇÃO 3: ANÁLISE DE CONFLITO DEFENSIVO');
    const end = SOURCE.indexOf('aria-label={tr(\'Campinho Tático 2D e Estruturas de Jogo\')}');
    assert.ok(start > 0 && end > start, 'analysis region not found');
    const region = SOURCE.slice(start, end);
    const offenders: string[] = [];
    for (const m of region.matchAll(/(tr\()?'((?:[^'\\]|\\.)*)'/g)) {
      const literal = m[2].replace(/\\'/g, "'");
      if (!PORTUGUESE.test(literal) || /^[A-Z0-9 ._/+-]+$/.test(literal)) continue; // 'W-DE' is a position label, not "de"
      if (m[1]) assert.ok(CATALOG.has(literal), `tr('${literal}') has no tactical catalog entry`);
      else if (!CATALOG.has(literal)) offenders.push(literal);
    }
    assert.deepEqual(offenders, []);
    assert.equal(/`[^`]*(?:Bloqueador|BOX|CAIXA|VANTAGEM)[^`]*`/.test(region), false, 'Portuguese template literal left in the analysis');
    assert.match(region, /\[activeCoverage, effectiveStrength, effectiveGeometry, tr, players\]/);
    assert.match(region, /displayBoxCount, selectedPreset, formation, tr\]/);
  });

  await t.test('analysis translations: placeholders resolve and recommended runs stay stored in Portuguese-safe form', () => {
    const advice = translate('en-US', 'BOX EQUILIBRADO (HAT-ON-A-HAT): Combate mano-a-mano de {blockers} x {defenders}. Explore a técnica favorável no {gap} ({label}) e evite penetração no {worst}.');
    assert.match(advice, /^BALANCED BOX/);
    assert.deepEqual(placeholders(advice), ['blockers', 'defenders', 'gap', 'label', 'worst']);
    assert.equal(translate('es-MX', 'D-Gap Esquerdo'), 'D-Gap Izquierdo');
    assert.equal(translate('pt-BR', 'D-Gap Esquerdo'), 'D-Gap Esquerdo');
    // The raw run concept feeds the run-family override, so only the displayed text is translated.
    assert.match(SOURCE, /setOverrideRunConcept\(gapMatrixAnalysis\.bestAlley\.recommendedRun\)/);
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
