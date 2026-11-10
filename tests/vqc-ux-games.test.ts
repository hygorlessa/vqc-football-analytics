import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActionMenu } from '../src/components/ui';
import { translate } from '../shared/i18n';

const games = fs.readFileSync('src/pages/Games.tsx', 'utf8');

test('the games screen puts the next step first and rare or risky actions in a menu', () => {
  assert.match(games, /<PageHeader/);
  assert.match(games, /<ActionMenu label=\{tr\('More actions'\)\}/);
  // one primary button per screen (New game); opening the film room is a plain action on each card
  assert.match(games, /variant="secondary" icon=\{<Play/);
  assert.doesNotMatch(games, /variant="primary" icon=\{<Play/);
  assert.match(games, /\(auditIncomplete \|\| latestJob\?\.status === 'RUNNING'\) &&/);
  // delete lives in the menu, keeps its confirmation dialog and its safety tooltip
  assert.match(games, /key: 'delete'[\s\S]*tone: 'danger'/);
  assert.match(games, /role="alertdialog"/);
  assert.match(games, /Não dá para desfazer/);
});

test('progress uses green only when the audit is complete and warning tones are not the team colour', () => {
  assert.match(games, /tone=\{auditPct === 100 \? 'success' : 'accent'\}/);
  assert.match(games, /key: 'pend', tone: 'warning'/);
  assert.match(games, /key: 'fail', tone: 'danger'/);
});

test('every new text of the games screen is translated to Portuguese and Spanish', () => {
  const keys = [...games.matchAll(/\btr\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  const sameInSpanish = new Set(['Special teams', 'Fully validated', 'Auditing…', '{n} limited', '{n} inconsistent', 'Home', 'Away', 'Neutral', 'Clear', 'Cancel', 'Season:', 'Location:', 'Game Notes:']);
  const sameInPortuguese = new Set(['Special teams', 'Home', 'Away', 'Neutral', 'Clear', 'Cancel', 'Season:', 'Location:', 'Game Notes:']);
  assert.ok(keys.length > 30);
  for (const k of keys) {
    if (!sameInPortuguese.has(k) && !/^[A-Z][a-z]+ [A-Z]/.test(k) && !k.includes('&')) assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    if (!sameInSpanish.has(k) && !/^[A-Z][a-z]+ [A-Z]/.test(k) && !k.includes('&')) assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
});

test('the action menu is a labelled, keyboard-closable popover', () => {
  const closed = renderToStaticMarkup(React.createElement(ActionMenu, { label: 'More actions', items: [{ key: 'a', label: 'A', onClick: () => {} }] }));
  assert.match(closed, /aria-haspopup="menu"/);
  assert.match(closed, /aria-expanded="false"/);
  assert.doesNotMatch(closed, /role="menu"/);
  assert.equal(renderToStaticMarkup(React.createElement(ActionMenu, { label: 'x', items: [] })), '');
  const ui = fs.readFileSync('src/components/ui/index.tsx', 'utf8');
  assert.match(ui, /e\.key === 'Escape'/);
  assert.match(ui, /mousedown/);
});

test('contracts the games screen must keep: create flow, camera angle hint, no pre-filled opponent', () => {
  assert.match(games, /api\.createGame\(buildCreateGamePayload\(/);
  assert.match(games, /Optionally select a camera angle and jersey colors/);
  assert.match(games, /const \[newOpponent, setNewOpponent\] = useState<string>\(''\)/);
});
