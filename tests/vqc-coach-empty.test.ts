import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';
import { COACH_TIPS, pickTip } from '../src/components/copilot/coachTips';

const read = (f: string) => fs.readFileSync(f, 'utf8');

test('the QC tips explain the weights and say that QC stays a human decision', () => {
  assert.equal(pickTip('qc', new Set(), 0)?.id, 'qc-weights');
  const human = COACH_TIPS.qc.find((t) => t.id === 'qc-human');
  assert.ok(human && /nunca valida/.test(human.text));
  for (const tip of COACH_TIPS.qc) {
    assert.notEqual(translate('en-US', tip.text), tip.text, tip.id + ' en');
    assert.notEqual(translate('es-MX', tip.text), tip.text, tip.id + ' es');
  }
  assert.match(read('src/pages/QCQueue.tsx'), /<CoachTip page="qc" \/>/);
});

test('Pigskin replaces the icon only on first-step empty screens, never on error or partition messages', () => {
  const ui = read('src/components/ui/index.tsx');
  assert.match(ui, /mascot \? <PixelFootballMascot size="md" mood=\{mascot\} \/> : icon/);
  const withMascot = ['Games', 'OpponentsView', 'PlayerProfilesView', 'SpecialTeamsView', 'TacticalIntelligence', 'Dashboard'];
  for (const f of withMascot) assert.match(read(`src/pages/${f}.tsx`), /<EmptyState[^>]*mascot="idle"/s, f);
  assert.match(read('src/pages/QCQueue.tsx'), /mascot="celebrating"/);
  for (const f of ['BenchmarkCenter', 'VulnerabilitiesView', 'TendencyEngineView', 'GamePlanBoard']) assert.doesNotMatch(read(`src/pages/${f}.tsx`), /mascot=/, f);
});
