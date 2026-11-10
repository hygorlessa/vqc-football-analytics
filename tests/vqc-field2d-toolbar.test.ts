import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/components/field/TacticalField2D.tsx', 'utf8');
const start = src.indexOf('BARRA DA FASE 2: TRACKING TEMPORAL');
const end = src.indexOf('{/* Banner Informativo do Modo Designer Ativo */}');
const bar = src.slice(start, end);
const EMOJI = /[\u{1F300}-\u{1FAFF}☀-➿⏩-⏺]/u;

test('the toolbar has three named groups and every on/off control says its state with aria-pressed', () => {
  assert.ok(start > 0 && end > start);
  assert.match(bar, /aria-label=\{tr\('Momento da jogada'\)\}/);
  assert.match(bar, /aria-label=\{tr\('Camadas do campo'\)\}/);
  for (const t of ['Ferramentas', 'Camadas', 'Tracking Temporal:']) assert.ok(bar.includes(`tr('${t}')`), t);
  for (const state of ['showCoverageZones', 'showConflictHeatmap', 'showTrajectories', 'showGapMatrix', 'autoCounterActive', 'isDesignerMode', 'isPlayingTimeline']) {
    assert.match(bar, new RegExp(`aria-pressed=\\{${state}\\}`), state);
  }
  assert.equal((bar.match(/aria-pressed=\{effectiveTemporalPhase === /g) || []).length, 3);
  assert.doesNotMatch(bar, /'ON' : 'OFF'/);
});

test('every handler and gate of the old toolbar is still wired', () => {
  for (const h of ['setTemporalPhase(\'PRE_SNAP\')', 'setTemporalPhase(\'AT_SNAP\')', 'setTemporalPhase(\'POST_SNAP\')', 'onSeekVideo(Math.max(0, snapMoment - 1.5))', 'onSeekVideo(snapMoment)', 'onSeekVideo(snapMoment + 2.0)',
    'setVideoSyncEnabled(!videoSyncEnabled)', 'setIsPlayingTimeline(!isPlayingTimeline)', 'setShowCoverageZones(!showCoverageZones)', 'setShowConflictHeatmap(!showConflictHeatmap)',
    'setShowTrajectories(!showTrajectories)', 'setShowGapMatrix(next)', 'setAutoCounterActive(next)', 'setIsDesignerMode(!isDesignerMode)', 'onClick={handleResetAlignment}', 'setSaveModalOpen(true)', 'setSavedDrawerOpen(true)', 'onClick={handleOpenPlaycardModal}']) {
    assert.ok(bar.includes(h), h);
  }
  assert.match(bar, /\{enableDesignerMode && \(/);
  assert.match(bar, /\{savedDesigns\.length > 0 && \(/);
});

test('no emoji and no text under 12 px in the header, the toolbar and the banners above the field', () => {
  const top = src.slice(src.indexOf('HEADER INTEGRADO COM A LEGENDA'), src.indexOf('ÁREA GRÁFICA DO CAMPINHO'));
  assert.doesNotMatch(top.replace(/\/\*[\s\S]*?\*\//g, ''), EMOJI);
  assert.doesNotMatch(top, /text-\[(9|10|11)px\]/);
  assert.doesNotMatch(top, /font-mono/);
  assert.match(src, /const FIELD_CHIP = 'flex min-h-10 /);
});

test('the toolbar texts are translated and the coverage toggle exists once', () => {
  for (const k of ['1. Pré-snap', '2. No snap (T=0)', '3. Pós-snap (rotas)', 'Animar jogada', 'Contra-ataque IA', 'Camadas', 'Ferramentas', 'Conflito', 'Rotas']) {
    assert.notEqual(translate('en-US', k), k, k + ' en');
  }
  assert.equal((bar.match(/tr\('Zonas de Cobertura'\)/g) || []).length, 1);
  assert.match(src, /\{!temporalTrackingEnabled && \(/);
});
