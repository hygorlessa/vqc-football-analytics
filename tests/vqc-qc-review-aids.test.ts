import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';
import { hasNoClassification, canRestoreQcStatus } from '../src/pages/QCQueue';

const qc = fs.readFileSync('src/pages/QCQueue.tsx', 'utf8');

test('a play counts as unclassified only when neither coverage nor front is known', () => {
  assert.equal(hasNoClassification({ coverage: 'UNKNOWN', front: 'UNKNOWN' } as never), true);
  assert.equal(hasNoClassification({ coverage: '' as never, front: undefined as never }), true);
  assert.equal(hasNoClassification({ coverage: 'COVER 3 SKY', front: 'UNKNOWN' } as never), false);
  assert.equal(hasNoClassification({ coverage: 'UNKNOWN', front: 'OVER' } as never), false);
});

test('validating a play with no classification needs a second, deliberate click, and bulk validation is refused for them', () => {
  assert.match(qc, /const handleValidate = \(snap: SnapMaster\) => \{\s*\/\/[^\n]*\n\s*if \(hasNoClassification\(snap\)\) \{\s*setConfirmOne\(snap\.snapId\);\s*return;\s*\}\s*void decide\(snap, 'validate'\);/);
  assert.match(qc, /const bulkValidateBlocked = selectedSnaps\.some\(\(s\) => hasNoClassification\(s\)\)/);
  assert.match(qc, /disabled=\{bulkValidateBlocked\}/);
  // every bulk action, validate included, asks first
  assert.match(qc, /setConfirmBulk\('lower'\)/);
  assert.match(qc, /setConfirmBulk\('exclude'\)/);
  assert.match(qc, /setConfirmBulk\('validate'\)/);
  assert.match(qc, /onClick=\{\(\) => void runBulk\(confirmBulk\)\}/);
});

test('undo is offered only when the old QC status can really be written back; excluding always asks first', () => {
  assert.equal(canRestoreQcStatus('LIMITED'), true);
  assert.equal(canRestoreQcStatus('VALIDATED'), true);
  assert.equal(canRestoreQcStatus('UPLOADED'), false);
  assert.equal(canRestoreQcStatus(undefined), false);
  assert.match(qc, /done\.every\(\(d\) => d\.restorable\) \? \{ text, undo: done \} : \{ text: `\$\{text\} \$\{hint\}` \}/);
  assert.match(qc, /const handleExclude = \(snap: SnapMaster\) => setConfirmExclude\(snap\.snapId\);/);
  assert.match(qc, /onClick=\{\(\) => void decide\(snap, 'exclude'\)\}/);
  assert.match(qc, /targetSnap \|\| confirmOne \|\| confirmExclude \|\| confirmBulk/);
});

test('every decision can be undone by writing back the values it replaced, and failures are shown, not swallowed', () => {
  assert.match(qc, /const previous = previousValues\(snap, Object\.keys\(patch\)\)/);
  assert.match(qc, /api\.updateSnap\(item\.snapId, item\.previous, 'Undo: QC decision reverted by coach'\)/);
  assert.match(qc, /previousValues\(snap, \['coverage', 'qcStatus', 'useInAnalytics', 'analyticsWeight'\]\)/);
  assert.match(qc, /kind: 'error', text: tr\('Could not update the play\. Nothing was changed\.'\)/);
  assert.match(qc, /role=\{notice\.kind === 'error' \? 'alert' : 'status'\}/);
  // a card is locked while its update is running, so a double click cannot send two decisions
  assert.match(qc, /if \(busy\.has\(snap\.snapId\)\) return;/);
});

test('shortcuts act on the focused card only, never while typing or while a dialog is open', () => {
  assert.match(qc, /if \(targetSnap \|\| confirmOne \|\| confirmExclude \|\| confirmBulk \|\| isTypingTarget\(e\.target\)\) return;/);
  assert.match(qc, /if \(e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey \|\| e\.repeat\) return;/);
  for (const [key, call] of [['v', 'handleValidate(activeSnap)'], ['l', 'handleLowerConfidence(activeSnap)'], ['e', 'handleExclude(activeSnap)'], ['x', 'toggleSelected(activeSnap.snapId)'], ['o', 'onOpenFilmRoomSnap(activeSnap.gameId, activeSnap.snapId)']]) {
    assert.ok(qc.includes(`key === '${key}'`) && qc.includes(call), key);
  }
  assert.match(qc, /key === 'j' \|\| key === 'arrowdown'/);
});

test('the queue loads reviews a few at a time and the T=0 thumbnail is honest about an unconfirmed T=0', () => {
  assert.match(qc, /const CHUNK = 6;/);
  assert.match(qc, /Promise\.all\(part\.map\(\(s\) => api\.getQCReviews\(s\.snapId\)/);
  assert.match(qc, /segmentationStatus === 'COACH_CONFIRMED'/);
  assert.match(qc, /Estimated T=0 frame \(not confirmed\)/);
  assert.match(qc, /onError=\{\(\) => setFailed\(true\)\}/);
});

test('the new texts are translated', () => {
  for (const k of ['Undo', 'Validate anyway', 'No classification', 'Select all shown ({n})', 'Decision undone.', 'Estimated T=0 frame (not confirmed)']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
