import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_CV_FILE_CHARS, parseCvCandidateFile } from '../src/components/copilot/cvCandidateFile';
import { MAX_CV_CANDIDATES } from '../server/analytics/copilotRequest';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/cv-candidates-lab-export.sample.json', import.meta.url), 'utf8')) as {
  valid: Record<string, unknown>[];
  invalid: { name: string; record: Record<string, unknown> }[];
};

test('CV candidate file reader — browser pre-check before anything is sent', async (t) => {
  await t.test('accepts a list and an object with "candidates"; keeps valid records', () => {
    const a = parseCvCandidateFile(JSON.stringify(fixture.valid));
    const b = parseCvCandidateFile(JSON.stringify({ candidates: fixture.valid }));
    assert.equal(a.error, null);
    assert.equal(a.records.length, fixture.valid.length);
    assert.deepEqual(a.records, b.records);
    assert.deepEqual(a.rejected, []);
  });

  await t.test('drops invalid records and reports the contract codes by index', () => {
    const r = parseCvCandidateFile(JSON.stringify([fixture.valid[0], fixture.invalid.find((i) => i.name === 'confirmedIdentity')!.record, 42]));
    assert.equal(r.records.length, 1);
    assert.deepEqual(r.rejected[0], { index: 1, codes: ['CONFIRMED_IDENTITY_FORBIDDEN'] });
    assert.deepEqual(r.rejected[1], { index: 2, codes: ['NOT_AN_OBJECT'] });
  });

  await t.test('reports unreadable input without throwing', () => {
    assert.match(parseCvCandidateFile('{not json').error ?? '', /JSON/);
    assert.match(parseCvCandidateFile('{"x":1}').error ?? '', /candidates/);
    assert.match(parseCvCandidateFile('"x"'.repeat(1) + ' '.repeat(MAX_CV_FILE_CHARS)).error ?? '', /grande demais/);
  });

  await t.test('never sends more than the server accepts and counts what was left out', () => {
    const many = Array.from({ length: MAX_CV_CANDIDATES + 5 }, () => fixture.valid[0]);
    const r = parseCvCandidateFile(JSON.stringify(many));
    assert.equal(r.records.length, MAX_CV_CANDIDATES);
    assert.equal(r.truncated, 5);
  });

  await t.test('does not persist anything: pure function with no storage access', () => {
    const src = readFileSync(new URL('../src/components/copilot/cvCandidateFile.ts', import.meta.url), 'utf8');
    assert.ok(!/localStorage|sessionStorage|indexedDB|fetch\(/.test(src));
  });
});
