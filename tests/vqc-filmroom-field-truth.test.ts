import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { snapFieldIsIllustrative } from '../src/utils/snapFieldLabels';

test('a snap with no formation, front or coverage only gets an example drawing', () => {
  assert.equal(snapFieldIsIllustrative({}), true);
  assert.equal(snapFieldIsIllustrative({ formation: 'UNKNOWN', front: ' unknown ', coverage: '' }), true);
  assert.equal(snapFieldIsIllustrative({ formation: null, front: undefined, coverage: null }), true);
  assert.equal(snapFieldIsIllustrative({ formation: 'TRIPS RIGHT' }), false);
  assert.equal(snapFieldIsIllustrative({ formation: 'UNKNOWN', front: 'OVER' }), false);
  assert.equal(snapFieldIsIllustrative({ coverage: 'COVER 3 SKY' }), false);
});

test('the Film Room 2D field never passes a template off as video: it flags the example and draws the coach marks', () => {
  const src = fs.readFileSync('src/pages/FilmRoom.tsx', 'utf8');
  assert.match(src, /illustrative=\{fieldIllustrative\}/);
  assert.match(src, /const fieldIllustrative = .*snapFieldIsIllustrative\(selectedSnap\)/);
  // The coach's own marks are drawn only while they still describe the current evidence.
  assert.match(src, /isLayoutCurrent\(selectedSnap\.coachFieldLayout, selectedSnap\) && \(/);
  assert.match(src, /<CoachFieldLayoutBoard/);
});
