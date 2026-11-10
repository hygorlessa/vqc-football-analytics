import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendCopilotQaLog, COPILOT_LOG_MAX_FILE_BYTES, type CopilotQaEntry } from '../server/services/copilotQaLog';

const entry = (over: Partial<CopilotQaEntry> = {}): CopilotQaEntry => ({
  ownerId: 'uid-secret-123', question: 'blitz?', opponent: 'Demo Wildcats',
  answer: { answerText: 'ok', tacticalBreakdown: ['a'], supportingSnapIds: ['S1'], suggestedQuestions: [], mascotMood: 'talking' }, ...over
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-qa-log-'));

test('off without a directory or with a relative one', () => {
  assert.equal(appendCopilotQaLog(entry(), undefined), false);
  assert.equal(appendCopilotQaLog(entry(), 'relative/dir'), false);
});

test('writes one JSON line per answer with the owner only as a hash', () => {
  const dir = tmp();
  const now = new Date('2026-11-10T12:00:00Z');
  assert.equal(appendCopilotQaLog(entry(), dir, now), true);
  assert.equal(appendCopilotQaLog(entry({ question: 'cobertura' }), dir, now), true);
  const lines = fs.readFileSync(path.join(dir, 'copilot-2026-11-10.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  assert.equal(lines[1].question, 'cobertura');
  assert.match(lines[0].owner, /^[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(lines).includes('uid-secret-123'));
  assert.equal(lines[0].answer.answerText, 'ok');
});

test('stops at the size cap and never throws on an unwritable path', () => {
  const dir = tmp();
  const now = new Date('2026-11-10T12:00:00Z');
  fs.writeFileSync(path.join(dir, 'copilot-2026-11-10.jsonl'), Buffer.alloc(COPILOT_LOG_MAX_FILE_BYTES));
  assert.equal(appendCopilotQaLog(entry(), dir, now), false);
  const blocker = path.join(tmp(), 'file');
  fs.writeFileSync(blocker, 'x');
  assert.doesNotThrow(() => appendCopilotQaLog(entry(), path.join(blocker, 'sub'), now));
});
