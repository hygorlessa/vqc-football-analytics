import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateCvCandidate, type CvCandidateRecord } from '../server/analytics/cvCandidateContract';

// Parity with the lab exporter (nflpipe export_candidates, outside this repo). The fixture is SYNTHETIC: valid records built by the
// exporter and mutated invalid ones with the issue codes its mirror validator reports. No real video, frame, label or identifier.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/cv-candidates-lab-export.sample.json', import.meta.url), 'utf8')) as {
  valid: CvCandidateRecord[];
  invalid: { name: string; record: CvCandidateRecord; expectedCodes: string[] }[];
};

test('lab exporter records and the TypeScript CV candidate validator agree', async (t) => {
  await t.test('every exported valid record passes', () => {
    assert.ok(fixture.valid.length >= 5);
    for (const record of fixture.valid) {
      assert.deepEqual(validateCvCandidate(record), [], `${record.kind}/${record.status} should be valid`);
    }
  });

  await t.test('exported records are candidate-only by construction', () => {
    for (const r of fixture.valid) {
      assert.equal(r.confirmedIdentity, false);
      assert.equal(r.persist, false);
      assert.equal(r.canUseInTacticalAnalysis, false);
      assert.equal(r.reviewStatus, 'UNREVIEWED');
      assert.equal(r.timestampSemantics, 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS');
    }
  });

  for (const item of fixture.invalid) {
    await t.test(`invalid case "${item.name}" yields the same codes in both validators`, () => {
      const codes = validateCvCandidate(item.record).map((i) => i.code).sort();
      assert.deepEqual(codes, [...item.expectedCodes].sort());
    });
  }
});
