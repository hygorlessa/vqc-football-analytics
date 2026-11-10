import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';
import { findGlossaryEntries, isExplainerQuestion } from '../server/analytics/copilotGlossary';

const read = (f: string) => fs.readFileSync(f, 'utf8');

test('the drawer sends a handed-over question exactly once per id', () => {
  const drawer = read('src/components/copilot/CoachCopilotDrawer.tsx');
  assert.match(drawer, /autoAsk\?: \{ id: number; question: string \} \| null/);
  assert.match(drawer, /handledAskRef\.current === autoAsk\.id\) return;/);
  assert.match(drawer, /handledAskRef\.current = autoAsk\.id;\s+void handleSend\(autoAsk\.question\);/);
});

test('the cards ask about the football term of the card, only when the record knows its opponent', () => {
  const t = read('src/pages/TendencyEngineView.tsx');
  assert.match(t, /resolveRecordOpponent\(tend, snaps\) && tend\.primaryValue && \(/);
  assert.match(t, /question=\{fill\(tr\('What is \{term\}\?'\), \{ term: tend\.primaryValue \}\)\}/);
  const v = read('src/pages/VulnerabilitiesView.tsx');
  assert.match(v, /resolveRecordOpponent\(v, snaps\) && v\.primaryAttack && \(/);
  assert.match(v, /question=\{fill\(tr\('What is \{term\}\?'\), \{ term: v\.primaryAttack \}\)\}/);
  const launcher = read('src/components/copilot/CoachCopilotLauncher.tsx');
  assert.match(launcher, /disabled=\{!ready\}/);
  assert.doesNotMatch(launcher, /api\./);
});

test('the question is one the deterministic engine reads as an explainer, in all three languages', () => {
  for (const locale of ['pt-BR', 'en-US', 'es-MX'] as const) {
    const q = translate(locale, 'What is {term}?').replace('{term}', 'COVER 3 SKY');
    const norm = q.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    assert.ok(isExplainerQuestion(norm), locale + ': ' + q);
    assert.ok(findGlossaryEntries(norm).length >= 0);
  }
  assert.notEqual(translate('pt-BR', 'Ask Pigskin about this'), 'Ask Pigskin about this');
  assert.notEqual(translate('es-MX', 'Ask Pigskin about this'), 'Ask Pigskin about this');
});

import { resolveRecordOpponent } from '../src/utils/recordOpponent';

test('a record belongs to an opponent only when it says so or its evidence points to exactly one', () => {
  const snaps = [{ snapId: 'a', opponent: 'Wildcats' }, { snapId: 'b', opponent: 'Wildcats' }, { snapId: 'c', opponent: 'Tigers' }];
  assert.equal(resolveRecordOpponent({ opponent: ' Lions ' }, snaps), 'Lions');
  assert.equal(resolveRecordOpponent({ supportingSnapIds: ['a', 'b'] }, snaps), 'Wildcats');
  assert.equal(resolveRecordOpponent({ opponentEvidence: { supportingSnapIds: ['c'] } }, snaps), 'Tigers');
  assert.equal(resolveRecordOpponent({ supportingSnapIds: ['a', 'c'] }, snaps), '');
  assert.equal(resolveRecordOpponent({ supportingSnapIds: ['ghost'] }, snaps), '');
  assert.equal(resolveRecordOpponent({}, snaps), '');
  assert.equal(resolveRecordOpponent({}, [{ snapId: 'a', opponent: 'Wildcats' }]), 'Wildcats');
  assert.equal(resolveRecordOpponent({}, []), '');
});
