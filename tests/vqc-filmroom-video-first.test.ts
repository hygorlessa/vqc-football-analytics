import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const room = fs.readFileSync('src/pages/FilmRoom.tsx', 'utf8');
const beforeVideo = room.slice(room.indexOf('{/* Top Film Room Bar */}'), room.indexOf('{/* One vertically scrolling workspace'));

test('on phones the secondary header actions share one menu and keep their gates', () => {
  assert.match(beforeVideo, /<div className="sm:hidden">\s*<ActionMenu/);
  assert.match(beforeVideo, /key: 'upload'[\s\S]{0,200}setShowUploadModal\(true\)/);
  assert.match(beforeVideo, /key: 'resume'[\s\S]{0,300}onClick: handleResumeAudit, disabled: !!runningAgent \|\| !snapTimingConfirmed/);
  assert.match(beforeVideo, /<span className="hidden sm:contents">/);
  assert.match(beforeVideo, /onClick=\{handleRunFullPipeline\}/);
});

test('the T=0 alert and the audit steps take one line on small screens and keep every word on large ones', () => {
  const alert = beforeVideo.slice(beforeVideo.indexOf('role="alert"'), beforeVideo.indexOf('role="alert"') + 1500);
  assert.match(alert, /hidden lg:inline/);
  assert.match(alert, /<details className="lg:hidden">/);
  assert.equal((alert.match(/Mark the exact T=0 in the film player \(key T or Enter\)/g) || []).length, 2);
  assert.match(beforeVideo, /<details className="min-w-0 lg:hidden">/);
  assert.match(beforeVideo, /hidden min-w-0 flex-wrap items-center gap-2 lg:flex/);
  assert.match(beforeVideo, /Audit pipeline: \{n\} of 4 steps/);
  for (const n of ['1. Media', '2. Film Tagger', '3. Tactical', '4. QC Validator']) assert.ok(beforeVideo.includes(n), n);
});

test('nothing sits between the controls and the video except one scrollable row, and the tip moved below the video', () => {
  assert.match(beforeVideo, /flex shrink-0 flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain whitespace-nowrap/);
  assert.doesNotMatch(beforeVideo, /<CoachTip/);
  assert.ok(room.indexOf('<CoachTip') > room.indexOf('data-testid="vqc-film-analysis"'));
  assert.equal((room.match(/<FilmPlayer/g) || []).length, 1);
});

test('the new texts are translated', () => {
  for (const k of ['More actions', 'What to do', 'Audit pipeline: {n} of 4 steps', 'Resume ({s})', 'Confirm the Snap Moment (T=0) first']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
