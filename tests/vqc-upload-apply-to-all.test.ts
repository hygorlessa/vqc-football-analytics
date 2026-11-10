/** "Apply to all" in the upload queue changes only clips that have not started uploading, and only the chosen field. Pure unit test. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {applyPreUploadToAll} from '../src/components/videoUploadBulk';

const task = (id: string, phase: string, extra: Record<string, unknown> = {}) => ({
  id, state: {phase}, preUpload: {cameraAngle: '', offenseJerseyColor: '', defenseJerseyColor: ''}, ...extra
});

test('applies the value to READY and FAILED clips that have not started uploading', () => {
  const queue = [task('a', 'READY'), task('b', 'FAILED'), task('c', 'READY')];
  const out = applyPreUploadToAll(queue, 'cameraAngle', 'ALL-22');
  assert.deepEqual(out.map((t) => t.preUpload.cameraAngle), ['ALL-22', 'ALL-22', 'ALL-22']);
});

test('leaves clips that are uploading, finished or already have an uploader untouched', () => {
  const queue = [task('a', 'UPLOADING'), task('b', 'READY_FOR_ANALYSIS'), task('c', 'PAUSED'), task('d', 'READY', {uploader: {}}), task('e', 'READY')];
  const out = applyPreUploadToAll(queue, 'offenseJerseyColor', 'ORANGE');
  assert.deepEqual(out.map((t) => t.preUpload.offenseJerseyColor), ['', '', '', '', 'ORANGE']);
  assert.equal(out[0], queue[0], 'an untouched clip keeps its identity');
});

test('changes only the chosen field and keeps what the coach already set on a clip', () => {
  const queue = [{...task('a', 'READY'), preUpload: {cameraAngle: 'DRONE', offenseJerseyColor: 'WHITE', defenseJerseyColor: ''}}];
  const out = applyPreUploadToAll(queue, 'defenseJerseyColor', 'BLACK');
  assert.deepEqual(out[0].preUpload, {cameraAngle: 'DRONE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'BLACK'});
});

test('an empty value changes nothing and the input list is not mutated', () => {
  const queue = [task('a', 'READY')];
  assert.equal(applyPreUploadToAll(queue, 'cameraAngle', ''), queue);
  applyPreUploadToAll(queue, 'cameraAngle', 'TV');
  assert.equal(queue[0].preUpload.cameraAngle, '');
});
