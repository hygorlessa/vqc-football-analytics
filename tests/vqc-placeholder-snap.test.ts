import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findPristinePlaceholder, isPristinePlaceholder } from '../shared/placeholderSnap';

const placeholder = (clipId: string, over: Record<string, unknown> = {}) => ({
  snapId: `SNAP-${clipId}`, gameId: 'G1', clipId, snapMomentSource: 'DEFAULT_ESTIMATE', segmentationStatus: 'UNCONFIRMED', ...over
});

test('an untouched automatic snap is a placeholder', () => {
  assert.equal(isPristinePlaceholder(placeholder('CLIP-1')), true);
});

test('anything the coach touched, or a snap that is not the clip default, is not a placeholder', () => {
  assert.equal(isPristinePlaceholder(placeholder('CLIP-1', { segmentationStatus: 'COACH_CONFIRMED' })), false);
  assert.equal(isPristinePlaceholder(placeholder('CLIP-1', { snapMomentSource: 'COACH' })), false);
  assert.equal(isPristinePlaceholder(placeholder('CLIP-1', { coachFieldLayout: { version: 1 } })), false);
  assert.equal(isPristinePlaceholder(placeholder('CLIP-1', { snapId: 'SNAP-another-play' })), false);   // a second play on the clip
  assert.equal(isPristinePlaceholder(placeholder('CLIP-1', { clipId: undefined })), false);
});

test('the placeholder of the right game and clip is found; none once it was marked', () => {
  const snaps = [placeholder('CLIP-1'), placeholder('CLIP-2'), placeholder('CLIP-3', { gameId: 'G2' })];
  assert.equal(findPristinePlaceholder(snaps, 'G1', 'CLIP-2')?.snapId, 'SNAP-CLIP-2');
  assert.equal(findPristinePlaceholder(snaps, 'G1', 'CLIP-3'), null);
  assert.equal(findPristinePlaceholder(snaps, 'G1', undefined), null);
  const marked = [placeholder('CLIP-1', { segmentationStatus: 'COACH_CONFIRMED', snapMomentSource: 'COACH' })];
  assert.equal(findPristinePlaceholder(marked, 'G1', 'CLIP-1'), null);   // the second play on the clip may now be created
});

test('the create route refuses before the duplicate check, and the player reuses the placeholder before creating', () => {
  const api = fs.readFileSync('server/routes/api.ts', 'utf8');
  const route = api.slice(api.indexOf("router.post('/snaps'"));
  assert.ok(route.indexOf('PLACEHOLDER_SNAP') > 0 && route.indexOf('PLACEHOLDER_SNAP') < route.indexOf('findDuplicateSnap('));
  const player = fs.readFileSync('src/components/FilmPlayer.tsx', 'utf8');
  const create = player.slice(player.indexOf('const handleCreateNewSnapAtCurrentTime'));
  assert.ok(create.indexOf('isPristinePlaceholder(snap)') > 0 && create.indexOf('isPristinePlaceholder(snap)') < create.indexOf('api.createSnap('));
  assert.ok(create.includes("'PLACEHOLDER_SNAP'"));
});
