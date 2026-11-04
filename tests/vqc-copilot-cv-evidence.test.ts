import test from 'node:test';
import assert from 'node:assert/strict';
import { handleCopilotAsk, MAX_CV_CANDIDATES } from '../server/analytics/copilotRequest';
import { CopilotEngine } from '../server/analytics/copilotEngine';
import type { CvCandidateRecord } from '../server/analytics/cvCandidateContract';
import { SEED_SNAPS } from './fixtures/demoSeedData';
import { buildClassificationEvidenceMap } from '../server/types/football';

// The Copilot only counts audited snaps; the demo seed stands for audited snaps in these tests.
const snaps = SEED_SNAPS.map((s) => ({ ...s, auditVerified: true, classificationEvidence: s.classificationEvidence || buildClassificationEvidenceMap(s, 'FILM_TAGGER') }));
const opponent = 'Georgia Tech';
const eligible = CopilotEngine.getEligibleSnaps(snaps, opponent);
const foreign = snaps.find((s) => s.opponent !== opponent);

function candidate(snapId: string, over: Partial<CvCandidateRecord> = {}): CvCandidateRecord {
  return {
    contract: 'NFL-PIPELINE-MERGE-CANDIDATES-0.1',
    kind: 'MERGED_TRACK_GROUP',
    status: 'CANDIDATE',
    snapId,
    evidenceVersion: 1,
    analysisRunId: 'RUN-1',
    source: { tool: 'nflpipe', version: '0.2.0', sourceVideoSha256: 'b'.repeat(64) },
    frameIndex: 10,
    timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS',
    modelConfidence: null,
    validation: { level: 'DEVELOPMENT_PILOT', basis: 'blind human review on DEVELOPMENT clips' },
    reviewStatus: 'UNREVIEWED',
    canUseInTacticalAnalysis: false,
    confirmedIdentity: false,
    persist: false,
    calibration: { status: 'valid' },
    payload: { abstentionPolicy: 'mutual-best + margin', gateParameters: { tau: 30 } },
    ...over
  };
}

test('Copilot ask with CV candidates — read-only, owner-scoped, never changes the answer', async (t) => {
  assert.ok(eligible.length > 0 && foreign, 'seed data must contain eligible and foreign snaps');
  const ask = (body: unknown) => handleCopilotAsk(body, snaps, [], []);

  await t.test('without cvCandidates the response is exactly the engine answer (backward compatible)', () => {
    const r = ask({ question: 'quais as principais tendências observadas?', opponent });
    assert.equal(r.status, 200);
    if (r.status !== 200) return;
    assert.equal('cvEvidence' in r.payload, false);
    assert.deepEqual(r.payload, CopilotEngine.ask('quais as principais tendências observadas?', opponent, snaps, [], []));
  });

  await t.test('valid candidates for eligible snaps become cautious lines and do not alter the engine fields', () => {
    const plain = ask({ question: 'quais as principais tendências observadas?', opponent });
    const withCv = ask({ question: 'quais as principais tendências observadas?', opponent, cvCandidates: [candidate(eligible[0].snapId)] });
    assert.equal(withCv.status, 200);
    if (withCv.status !== 200 || plain.status !== 200) return;
    const { cvEvidence, ...rest } = withCv.payload;
    assert.deepEqual(rest, plain.payload);
    assert.equal(cvEvidence?.origin, 'REQUEST_SUPPLIED');
    assert.equal(cvEvidence?.acceptedCount, 1);
    assert.match(cvEvidence!.lines[0], /NÃO confirmado/);
  });

  await t.test('candidates for another opponent snap or with invalid contract are rejected with reasons', () => {
    const r = ask({
      question: 'quais as principais tendências observadas?', opponent,
      cvCandidates: [candidate(foreign!.snapId), candidate(eligible[0].snapId, { confirmedIdentity: true }), candidate(eligible[0].snapId, { persist: true })]
    });
    assert.equal(r.status, 200);
    if (r.status !== 200) return;
    assert.equal(r.payload.cvEvidence?.acceptedCount, 0);
    assert.equal(r.payload.cvEvidence?.rejectedCount, 3);
    assert.equal(r.payload.cvEvidence?.rejectedReasons.SNAP_NOT_ELIGIBLE, 1);
    assert.equal(r.payload.cvEvidence?.rejectedReasons.CONFIRMED_IDENTITY_FORBIDDEN, 1);
    assert.equal(r.payload.cvEvidence?.rejectedReasons.PERSIST_FORBIDDEN, 1);
    assert.deepEqual(r.payload.cvEvidence?.lines, []);
  });

  await t.test('a candidate cannot mark itself as tactical-ready without a human review', () => {
    const r = ask({ question: 'quais as principais tendências observadas?', opponent, cvCandidates: [candidate(eligible[0].snapId, { canUseInTacticalAnalysis: true })] });
    assert.equal(r.status === 200 && r.payload.cvEvidence?.acceptedCount, 0);
  });

  await t.test('malformed or oversized cvCandidates are rejected with 400', () => {
    assert.equal(ask({ question: 'x', opponent, cvCandidates: 'nope' }).status, 400);
    assert.equal(ask({ question: 'x', opponent, cvCandidates: [1, 2] }).status, 400);
    assert.equal(ask({ question: 'x', opponent, cvCandidates: Array.from({ length: MAX_CV_CANDIDATES + 1 }, () => candidate(eligible[0].snapId)) }).status, 400);
    assert.equal(ask({ question: 'x', opponent, cvCandidates: [{ ...candidate(eligible[0].snapId), payload: { blob: 'z'.repeat(40_000) } }] }).status, 400);
  });

  await t.test('question and opponent validation is unchanged', () => {
    assert.equal(ask({ question: '', opponent }).status, 400);
    assert.equal(ask({ question: 'x'.repeat(501), opponent }).status, 400);
    assert.equal(ask({ question: 'ok', opponent: 'o'.repeat(121) }).status, 400);
    assert.equal(ask(null).status, 400);
  });
});
