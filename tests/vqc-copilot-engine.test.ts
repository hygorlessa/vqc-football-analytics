import test from 'node:test';
import assert from 'node:assert/strict';
import { CopilotEngine } from '../server/analytics/copilotEngine';
import { SEED_SNAPS } from './fixtures/demoSeedData';
import { DEFAULT_ENGINE_CONFIG } from '../server/db/engineConfig';
import { TendencyEngine } from '../server/analytics/tendencyEngine';
import { buildClassificationEvidenceMap } from '../server/types/football';

test('VQC Coach Copilot — Tactical Grounding & Evidence-First Verification Suite', async (t) => {
  // The Copilot only counts audited, QC-validated snaps; the demo seed is treated as audited for these grounding tests.
  const preparedSnaps = SEED_SNAPS.map((s) => ({
    ...s,
    auditVerified: true,
    classificationEvidence: s.classificationEvidence || buildClassificationEvidenceMap(s, 'FILM_TAGGER')
  }));

  const tendencies = TendencyEngine.computeTendencies(
    preparedSnaps,
    [],
    DEFAULT_ENGINE_CONFIG,
    'Georgia Tech',
    true
  );

  await t.test('1. Responds to "quais as principais tendências observadas?" with statistical grounding', () => {
    const res = CopilotEngine.ask(
      'quais as principais tendências observadas?',
      'Georgia Tech',
      preparedSnaps,
      tendencies
    );

    assert.ok(res.answerText.includes('Georgia Tech'), 'Answer must mention the opponent');
    assert.ok(res.tacticalBreakdown.length > 0, 'Must provide tactical breakdown points');
    assert.ok(res.supportingSnapIds.length > 0, 'Must provide supporting snap IDs');
    assert.strictEqual(res.mascotMood, 'celebrating', 'Mascot mood should be celebrating when insights found');

    // Zero-Fabrication check: all supportingSnapIds must be present in SEED_SNAPS
    const validIds = new Set(preparedSnaps.map((s) => s.snapId));
    for (const snapId of res.supportingSnapIds) {
      assert.ok(validIds.has(snapId), `Cited snapId ${snapId} must exist in seed data`);
    }
  });

  await t.test('2. Responds to 3rd down queries with Cover 3 Sky and snap citations', () => {
    const res = CopilotEngine.ask(
      'qual a cobertura em 3ª descida?',
      'Georgia Tech',
      preparedSnaps,
      tendencies
    );

    assert.ok(res.answerText.includes('Cover 3 Sky'), 'Must mention Cover 3 Sky');
    assert.ok(res.keyMetric, 'Must provide key metric badge');
    assert.strictEqual(res.keyMetric?.value, 'COVER 3 SKY');
    assert.ok(res.supportingSnapIds.includes('GT-S001'), 'Must cite snap GT-S001');
  });

  await t.test('3. Responds to pressure/blitz queries with 4-man rush metrics', () => {
    const res = CopilotEngine.ask(
      'eles costumam mandar blitz?',
      'Georgia Tech',
      preparedSnaps,
      tendencies
    );

    assert.ok(res.answerText.includes('4'), 'Must mention 4-man rush or low blitz rate');
    assert.ok(res.keyMetric?.value.includes('4-MAN'), 'Key metric must reflect 4-man rush');
  });

  await t.test('4. Enforces Zero-Fabrication: never invents snap IDs or returns other opponent snaps', () => {
    const res = CopilotEngine.ask(
      'como é a defesa deles?',
      'Georgia Tech',
      preparedSnaps,
      tendencies
    );

    // Filter to ensure only Georgia Tech snaps are cited
    for (const snapId of res.supportingSnapIds) {
      const snap = preparedSnaps.find((s) => s.snapId === snapId);
      assert.strictEqual(snap?.opponent, 'Georgia Tech', 'All cited snaps must belong strictly to Georgia Tech');
    }
  });

  await t.test('5. Only audited, QC-validated or reclassified snaps are eligible (same bar as the counter-matrix)', () => {
    const base = preparedSnaps.find((s) => s.opponent === 'Georgia Tech')!;
    const variant = (snapId: string, patch: Partial<typeof base>) => ({ ...base, snapId, ...patch });
    const pool = [
      variant('OK-VALIDATED', { qcStatus: 'VALIDATED', auditVerified: true, useInAnalytics: 'YES' }),
      variant('OK-RECLASSIFIED', { qcStatus: 'RECLASSIFIED', auditVerified: true, useInAnalytics: 'YES' }),
      variant('NO-UNAUDITED', { qcStatus: 'VALIDATED', auditVerified: false }),
      variant('NO-AUDIT-MISSING', { qcStatus: 'VALIDATED', auditVerified: undefined }),
      variant('NO-REVIEW-REQUIRED', { qcStatus: 'REVIEW_REQUIRED', auditVerified: true }),
      variant('NO-AI-PENDING', { qcStatus: 'AI_PENDING' as typeof base.qcStatus, auditVerified: true }),
      variant('NO-EXCLUDED-FROM-ANALYTICS', { qcStatus: 'VALIDATED', auditVerified: true, useInAnalytics: 'NO' }),
      variant('NO-OTHER-OPPONENT', { opponent: 'Alabama', qcStatus: 'VALIDATED', auditVerified: true })
    ];
    assert.deepStrictEqual(
      CopilotEngine.getEligibleSnaps(pool, 'Georgia Tech').map((s) => s.snapId).sort(),
      ['OK-RECLASSIFIED', 'OK-VALIDATED']
    );
    const none = CopilotEngine.ask('como é a defesa deles?', 'Georgia Tech', pool.filter((s) => s.snapId.startsWith('NO-')), []);
    assert.deepStrictEqual(none.supportingSnapIds, []);
    assert.match(none.answerText, /N = 0/);
  });
});
