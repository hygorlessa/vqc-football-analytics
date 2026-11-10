import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/pages/GamePlanBoard.tsx', 'utf8');

test('the game plan keeps every data call and the check-override rule it saves', () => {
  for (const call of ['api.getGamePlan()', 'api.getOpponents()', 'api.getFormationCounterMatrix(tId, opp)', 'api.saveFormationCounterRules(teamId, playbookId, [newRule as any])']) assert.ok(src.includes(call), call);
  assert.match(src, /primaryDefensiveCallId: `CALL-\$\{overrideFront\}-\$\{overrideCoverage\}`/);
  assert.match(src, /handleDeleteCustomPlay\(play\.id\)/);
  for (const f of ['card.ourAttack', 'card.expectedDefensiveAnswer', 'card.ourCounterCounter', 'card.threatDescription', 'card.automaticCheck', 'card.doNotCallConcept', 'card.whyItFails', 'call.counterCheck', 'sec.pressureRate']) assert.ok(src.includes(f), f);
});

test('tabs and dialog are accessible and the page drops monospace and emoji', () => {
  assert.match(src, /role="tablist"/);
  assert.match(src, /aria-selected=\{activeTab === tab\.key\}/);
  assert.match(src, /role="dialog" aria-modal="true"/);
  assert.match(src, /<PageHeader/);
  assert.doesNotMatch(src, /font-mono/);
  assert.doesNotMatch(src, /[\u2694\u{1F6E1}\u{1F504}\u26A0\u{1F6AB}\u274C]/u);
});

test('new game plan strings exist in Portuguese and Spanish', () => {
  for (const k of ['Attack calls', 'Alert situations', 'Avoid calls', 'Our attack', 'Do not call', 'Situational call sheet', 'Base coverage', 'Check / Counter']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
