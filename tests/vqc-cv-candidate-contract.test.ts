import test from 'node:test';
import assert from 'node:assert/strict';
import { digestCvCandidates, validateCvCandidate, type CvCandidateRecord } from '../server/analytics/cvCandidateContract';

const HASH = 'a'.repeat(64);

function base(overrides: Partial<CvCandidateRecord> = {}): CvCandidateRecord {
  return {
    contract: 'NFL-PIPELINE-MERGE-CANDIDATES-0.1',
    kind: 'MERGED_TRACK_GROUP',
    status: 'CANDIDATE',
    snapId: 'SNAP-001',
    evidenceVersion: 1,
    analysisRunId: 'RUN-001',
    source: { tool: 'nflpipe', version: '0.2.0', sourceVideoSha256: HASH },
    frameIndex: 120,
    timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS',
    modelConfidence: null,
    validation: { level: 'DEVELOPMENT_PILOT', basis: 'blind human review of 32 merges on 3 DEVELOPMENT clips' },
    reviewStatus: 'UNREVIEWED',
    canUseInTacticalAnalysis: false,
    confirmedIdentity: false,
    persist: false,
    calibration: { status: 'valid', reprojectionErrorYd: 0.2, heldOutErrorYd: 0.3 },
    payload: { abstentionPolicy: 'mutual-best + 0.7 margin', gateParameters: { tauDeltaE: 30 }, groups: [[3, 9]] },
    ...overrides
  };
}

const codes = (r: CvCandidateRecord) => validateCvCandidate(r).map((i) => i.code);

test('CV candidate contract — fail-closed read-only evidence for the Copilot', async (t) => {
  await t.test('accepts a complete, unreviewed candidate', () => {
    assert.deepEqual(validateCvCandidate(base()), []);
  });

  await t.test('rejects missing provenance and malformed source hash', () => {
    assert.ok(codes(base({ snapId: '' })).includes('MISSING_PROVENANCE'));
    assert.ok(codes(base({ evidenceVersion: 0 })).includes('MISSING_PROVENANCE'));
    assert.ok(codes(base({ source: { tool: 'nflpipe', version: '0.2.0', sourceVideoSha256: 'ABC' } })).includes('INVALID_SOURCE_HASH'));
  });

  await t.test('never confirms identity and never persists', () => {
    assert.ok(codes(base({ confirmedIdentity: true })).includes('CONFIRMED_IDENTITY_FORBIDDEN'));
    assert.ok(codes(base({ persist: true })).includes('PERSIST_FORBIDDEN'));
  });

  await t.test('tactical use requires an explicit human review with reviewer and timestamp', () => {
    assert.ok(codes(base({ canUseInTacticalAnalysis: true })).includes('TACTICAL_USE_WITHOUT_HUMAN_REVIEW'));
    assert.ok(codes(base({ reviewStatus: 'HUMAN_CONFIRMED', canUseInTacticalAnalysis: true })).includes('REVIEW_WITHOUT_REVIEWER'));
    const ok = base({ reviewStatus: 'HUMAN_CONFIRMED', canUseInTacticalAnalysis: true, reviewerId: 'Coach Lessa', reviewedAtUtc: '2026-11-03T12:00:00Z' });
    assert.deepEqual(validateCvCandidate(ok), []);
  });

  await t.test('model confidence is bounded and is not tactical confidence', () => {
    assert.ok(codes(base({ modelConfidence: 1.2 })).includes('INVALID_CONFIDENCE'));
    assert.ok(codes(base({ modelConfidence: Number.NaN })).includes('INVALID_CONFIDENCE'));
    assert.deepEqual(validateCvCandidate(base({ modelConfidence: 0.7 })), []);
  });

  await t.test('does not carry formation, motion, coverage, play-type or identity fields', () => {
    assert.ok(codes(base({ payload: { abstentionPolicy: 'x', gateParameters: {}, formation: 'TRIPS' } })).includes('FORBIDDEN_TACTICAL_LABEL'));
    assert.ok(codes(base({ payload: { abstentionPolicy: 'x', gateParameters: {}, nested: { motion: 'JET' } } })).includes('FORBIDDEN_TACTICAL_LABEL'));
    assert.ok(codes(base({ payload: { abstentionPolicy: 'x', gateParameters: {}, groups: [{ jerseyNumber: 12 }] } })).includes('FORBIDDEN_IDENTITY_FIELD'));
    assert.ok(codes(base({ payload: { abstentionPolicy: 'x', gateParameters: {}, athleteName: 'N' } })).includes('FORBIDDEN_IDENTITY_FIELD'));
  });

  await t.test('field geometry as a CANDIDATE needs a valid calibration; otherwise it must be UNKNOWN or INSUFFICIENT', () => {
    const los = (calibration: CvCandidateRecord['calibration'], status: CvCandidateRecord['status']) =>
      base({ kind: 'LOS_LINE', status, calibration, payload: { lineFieldXYd: 32.0 } });
    assert.ok(codes(los({ status: 'unvalidated' }, 'CANDIDATE')).includes('CALIBRATION_REQUIRED'));
    assert.ok(codes(los(undefined, 'CANDIDATE')).includes('CALIBRATION_REQUIRED'));
    assert.deepEqual(validateCvCandidate(los({ status: 'valid', reprojectionErrorYd: 0.3 }, 'CANDIDATE')), []);
    assert.deepEqual(validateCvCandidate(los({ status: 'invalid' }, 'UNKNOWN')), []);
  });

  await t.test('merged track groups must declare their abstention policy', () => {
    assert.ok(codes(base({ payload: { groups: [[1, 2]] } })).includes('MISSING_ABSTENTION_POLICY'));
  });

  await t.test('seek-request timestamps are not verified PTS; real-video homologation needs a human', () => {
    assert.ok(codes(base({ timestampSemantics: 'VERIFIED_PTS', payload: { abstentionPolicy: 'x', gateParameters: {}, ptsSource: 'FFMPEG_SEEK_REQUEST' } })).includes('UNVERIFIED_PTS_CLAIMED_AS_VERIFIED'));
    assert.ok(codes(base({ validation: { level: 'REAL_VIDEO_HOMOLOGATED', basis: 'x' } })).includes('OVERSTATED_VALIDATION'));
  });

  await t.test('unsupported kind or status fails closed', () => {
    assert.deepEqual(codes(base({ kind: 'FORMATION' as never })), ['INVALID_KIND_OR_STATUS']);
    assert.deepEqual(codes(base({ status: 'CONFIRMED' as never })), ['INVALID_KIND_OR_STATUS']);
  });

  await t.test('digest keeps only valid candidates of eligible snaps and never invents content', () => {
    const good = base();
    const wrongSnap = base({ snapId: 'SNAP-OTHER' });
    const bad = base({ confirmedIdentity: true });
    const d = digestCvCandidates([good, wrongSnap, bad], new Set(['SNAP-001']));
    assert.equal(d.accepted.length, 1);
    assert.equal(d.rejected.length, 2);
    assert.equal(d.lines.length, 1);
    assert.match(d.lines[0], /NÃO confirmado/);
    assert.match(d.lines[0], /DEVELOPMENT_PILOT/);
    const empty = digestCvCandidates([], new Set(['SNAP-001']));
    assert.deepEqual(empty.lines, []);
  });
});
