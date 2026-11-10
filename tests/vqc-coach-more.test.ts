import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';
import { COACH_TIPS, pickTip } from '../src/components/copilot/coachTips';

const read = (f: string) => fs.readFileSync(f, 'utf8');

test('the Film Room tips lead with the T=0 rule and the QC active-run rule, and are all translated', () => {
  const tips = COACH_TIPS.filmRoom;
  assert.equal(pickTip('filmRoom', new Set(), 0)?.id, 'film-t0-agents');
  assert.ok(tips.some((t) => t.id === 'film-qc-active'));
  for (const tip of tips) {
    assert.notEqual(translate('en-US', tip.text), tip.text, tip.id + ' en');
    assert.notEqual(translate('es-MX', tip.text), tip.text, tip.id + ' es');
  }
});

test('the Film Room shows the tip outside focus mode and the Game Plan opens Pigskin for the chosen opponent', () => {
  const film = read('src/pages/FilmRoom.tsx');
  const analysis = film.slice(film.indexOf('data-testid="vqc-film-analysis"'));
  assert.match(analysis, /viewMode !== 'focus' && <div className="px-3 pt-3 sm:px-5"><CoachTip page="filmRoom" skipIds=\{snapTimingConfirmed \? \[\] : \['film-t0-agents'\]\} \/><\/div>[\s\S]{0,60}Analysis Tabs/);
  assert.doesNotMatch(film.slice(0, film.indexOf('data-testid="vqc-film-analysis"')), /<CoachTip/);
  const board = read('src/pages/GamePlanBoard.tsx');
  assert.match(board, /actions=\{<CoachCopilotLauncher opponent=\{opponent\} \/>\}/);
});

test('the launcher needs an opponent, sends no data itself and the drawer no longer requires page data', () => {
  const launcher = read('src/components/copilot/CoachCopilotLauncher.tsx');
  assert.match(launcher, /disabled=\{!ready\}/);
  assert.match(launcher, /\{ready && <CoachCopilotDrawer/);
  assert.doesNotMatch(launcher, /api\./);
  const drawer = read('src/components/copilot/CoachCopilotDrawer.tsx');
  assert.match(drawer, /snaps\?: SnapMaster\[\]/);
  assert.match(drawer, /snaps && snaps\.length > 0/);
  assert.notEqual(translate('pt-BR', 'Choose an opponent first'), 'Choose an opponent first');
});
