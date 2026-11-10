import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { translate } from '../shared/i18n';
import { CardSkeletons, PageSkeleton, Skeleton } from '../src/components/ui';

const read = (f: string) => fs.readFileSync(f, 'utf8');

test('the skeletons announce what is loading and hide the grey blocks from screen readers', () => {
  const page = renderToStaticMarkup(React.createElement(PageSkeleton, { label: 'Loading tendencies...', variant: 'list' }));
  assert.match(page, /role="status" aria-label="Loading tendencies\.\.\."/);
  assert.match(page, /aria-hidden="true"/);
  const cards = renderToStaticMarkup(React.createElement(CardSkeletons, { label: 'Loading games...', count: 4, columns: 2 }));
  assert.equal((cards.match(/animate-pulse/g) || []).length, 4 * 4, 'four cards of four blocks');
  assert.match(cards, /role="status" aria-label="Loading games\.\.\."/);
  assert.match(renderToStaticMarkup(React.createElement(Skeleton, {})), /animate-pulse/);
  for (const variant of ['cards', 'list', 'form', 'detail', 'film'] as const) {
    assert.match(renderToStaticMarkup(React.createElement(PageSkeleton, { label: 'x', variant })), /animate-pulse/, variant);
  }
});

test('every full-page waiting state is a skeleton that keeps its translated message, with no spinner left', () => {
  const pages: Array<[string, string, string]> = [
    ['AdvanceScout', 'Generating Advance Scout Intelligence Dossier...', 'detail'],
    ['OpponentsView', 'Loading Opponents Library...', 'cards'],
    ['PlayerProfilesView', 'Loading Player Tendency Engine...', 'cards'],
    ['SpecialTeamsView', 'Loading Special Teams Scout Modules...', 'list'],
    ['TendencyEngineView', 'Loading tendencies...', 'list'],
    ['VulnerabilitiesView', 'Calculating Vulnerability Priority Scores (VPS)...', 'list'],
    ['GamePlanBoard', 'Synthesizing Tactical Game Plan Board...', 'cards'],
    ['SettingsView', 'Loading System Engine Configuration...', 'form'],
    ['FilmRoom', 'Loading Film Room Snaps...', 'film']
  ];
  for (const [file, key, variant] of pages) {
    const src = read(`src/pages/${file}.tsx`);
    assert.ok(src.includes(`<PageSkeleton label={`) && src.includes(`'${key}')`) || src.includes(`"${key}")`), `${file} label`);
    assert.match(src, new RegExp(`variant="${variant}"`), `${file} variant`);
    assert.notEqual(translate('pt-BR', key), key, `${file}: the message is translated`);
  }
});

test('lists that load inside a screen show card skeletons too: QC, benchmark, game-plan matrix, games', () => {
  assert.match(read('src/pages/QCQueue.tsx'), /<CardSkeletons label=\{tr\('Loading the QC queue\.\.\.'\)\} count=\{3\} \/>/);
  assert.match(read('src/pages/BenchmarkCenter.tsx'), /\{loading && <CardSkeletons /);
  assert.match(read('src/pages/GamePlanBoard.tsx'), /<CardSkeletons label=\{tr\('[^']*'\)\} count=\{3\} columns=\{3\} \/>/);
  assert.match(read('src/pages/Games.tsx'), /\{loading && games\.length === 0 && <CardSkeletons label=\{tr\('Loading games\.\.\.'\)\} count=\{4\} columns=\{2\} \/>\}/);
  assert.notEqual(translate('pt-BR', 'Loading games...'), 'Loading games...');
  assert.notEqual(translate('es-MX', 'Loading games...'), 'Loading games...');
});

test('the last screens that waited with plain text or a spinner now show skeletons: playbook, team settings, tactical intelligence', () => {
  assert.match(read('src/pages/PlaybookStudio.tsx'), /<PageSkeleton label=\{tr\('Carregando playbook…'\)\} variant="cards" \/>/);
  assert.match(read('src/pages/TeamSettings.tsx'), /<PageSkeleton label=\{tr\('Carregando configurações da equipe…'\)\} variant="form" \/>/);
  const intel = read('src/pages/TacticalIntelligence.tsx');
  assert.match(intel, /<CardSkeletons label=\{tr\('Validating current evidence\.\.\.'\)\} count=\{3\} columns=\{3\} \/>/);
  assert.match(intel, /snapsLoaded && !opponents\.length/, 'the empty state waits for the snaps to load');
});
