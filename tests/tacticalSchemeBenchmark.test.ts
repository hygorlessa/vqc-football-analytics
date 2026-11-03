import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  CANONICAL_MILESTONE_OFFSETS_SECONDS,
  type SnapMaster
} from '../server/types/football';
import {
  FrameDeltaCitationSchema,
  TacticalAnalystResponseSchema
} from '../server/schemas/footballSchemas';
import {
  computeTacticalSchemeBenchmark,
  COVERAGE_RULE_TO_FAMILY_MAP,
  type CoachTacticalReference
} from '../server/analytics/tacticalSchemeBenchmark';

describe('Tactical Scheme & Dynamic Intelligence Benchmark Suite', () => {
  describe('Canonical Milestone Text Anchors', () => {
    test('defines all canonical post-snap milestone timing offsets as array', () => {
      assert.deepStrictEqual(
        CANONICAL_MILESTONE_OFFSETS_SECONDS,
        [0.0, 0.25, 0.50, 0.75, 1.0, 1.5, 2.0, 3.0]
      );
    });
  });

  describe('FrameDeltaCitationSchema Validation', () => {
    test('parses valid frame delta citation and sets default evidenceStatus', () => {
      const valid = {
        startFrameOffsetSeconds: 0.5,
        endFrameOffsetSeconds: 1.5,
        observedEntity: 'Field Safety & Corner',
        kinematicObservation: 'Safety stepped down to bracket #2 inside while corner maintained outside leverage'
      };

      const parsed = FrameDeltaCitationSchema.parse(valid);
      assert.strictEqual(parsed.startFrameOffsetSeconds, 0.5);
      assert.strictEqual(parsed.endFrameOffsetSeconds, 1.5);
      assert.strictEqual(parsed.observedEntity, 'Field Safety & Corner');
      assert.strictEqual(parsed.evidenceStatus, 'PROVISIONAL_MODEL_CITED');
    });

    test('rejects empty observedEntity or kinematicObservation', () => {
      assert.throws(() => {
        FrameDeltaCitationSchema.parse({
          startFrameOffsetSeconds: 0.0,
          endFrameOffsetSeconds: 1.0,
          observedEntity: '',
          kinematicObservation: 'valid'
        });
      });

      assert.throws(() => {
        FrameDeltaCitationSchema.parse({
          startFrameOffsetSeconds: 0.0,
          endFrameOffsetSeconds: 1.0,
          observedEntity: 'Corner',
          kinematicObservation: ''
        });
      });
    });

    test('rejects unauthorized evidenceStatus (Zero-Fabrication invariant)', () => {
      assert.throws(() => {
        FrameDeltaCitationSchema.parse({
          startFrameOffsetSeconds: 0.0,
          endFrameOffsetSeconds: 1.0,
          observedEntity: 'Safety',
          kinematicObservation: 'Cover 2 drift',
          evidenceStatus: 'CONFIRMED_GROUND_TRUTH' as any
        });
      });
    });

    test('validates TacticalAnalystResponseSchema with dynamic citations and protection', () => {
      const responsePayload = {
        primaryPassConceptHypothesis: 'DAGGER',
        primaryCoverageHypothesis: 'COVER 4 MOD',
        primaryCoverageConfidence: 'HIGH',
        primaryFrontHypothesis: 'OVER',
        schemeWin: true,
        executionWin: false,
        opponentError: false,
        observedAction: 'Post route occupied free safety while dig cleared underneath linebackers',
        resultingConflict: 'Dig route cleared behind vacated hook zone',
        breakdownType: 'SCHEME',
        breakdownPoint: 'Mike linebacker committed to shallow drag',
        gamePlanNote: 'Exploit intermediate seam against quarters coverage',
        primaryProtectionHypothesis: 'HALF-SLIDE',
        frameDeltaCitations: [
          {
            startFrameOffsetSeconds: 1.0,
            endFrameOffsetSeconds: 2.0,
            observedEntity: 'Boundary Safety',
            kinematicObservation: 'Drove downhill on play action fake',
            evidenceStatus: 'PROVISIONAL_MODEL_CITED'
          }
        ]
      };

      const parsed = TacticalAnalystResponseSchema.parse(responsePayload);
      assert.strictEqual(parsed.primaryPassConceptHypothesis, 'DAGGER');
      assert.strictEqual(parsed.primaryCoverageHypothesis, 'COVER 4 MOD');
      assert.strictEqual(parsed.primaryProtectionHypothesis, 'HALF-SLIDE');
      assert.strictEqual(parsed.frameDeltaCitations.length, 1);
      assert.strictEqual(parsed.frameDeltaCitations[0].evidenceStatus, 'PROVISIONAL_MODEL_CITED');
    });
  });

  describe('Coverage Family Normalization Mapping', () => {
    test('normalizes split-field coverage variants to their canonical families', () => {
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 0'], 'COVER_0');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 1'], 'COVER_1');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 1 HOLE'], 'COVER_1');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 1 RAT'], 'COVER_1');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 2'], 'COVER_2');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['TAMPA 2'], 'COVER_2');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 3 SKY'], 'COVER_3');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 3 CLOUD'], 'COVER_3');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 3 MATCH / RIP-LIZ'], 'COVER_3');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 4 QUARTERS'], 'COVER_4');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 4 MOD'], 'COVER_4');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 4 MEG'], 'COVER_4');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['2-READ / PALMS'], 'COVER_4');
      assert.strictEqual(COVERAGE_RULE_TO_FAMILY_MAP['COVER 6 / QQH'], 'COVER_6');
    });
  });

  describe('Tactical Scheme Benchmark Engine', () => {
    // GOLD fixtures are private coach references and are never committed to Git.
    const goldFixturePath = path.resolve(process.cwd(), 'tests/fixtures/tactical_gold_benchmark.json');
    test('computes exact scorecard matches on gold fixture dataset', {
      skip: fs.existsSync(goldFixturePath) ? false : 'private GOLD fixture not present (never committed)'
    }, () => {
      const fixturePath = goldFixturePath;
      const raw = fs.readFileSync(fixturePath, 'utf8');
      const fixture = JSON.parse(raw) as {
        snaps: SnapMaster[];
        references: CoachTacticalReference[];
      };

      const report = computeTacticalSchemeBenchmark(fixture.snaps, fixture.references);

      assert.strictEqual(report.totalReferenceCount, 50);
      assert.strictEqual(report.developmentCount, 25);
      assert.strictEqual(report.holdoutCount, 25);
      assert.strictEqual(report.cases.length, 50);

      // Verify Holdout metrics meet or exceed the verification gates
      assert.ok(report.summary.holdoutRouteAgreementRate !== null);
      assert.ok(report.summary.holdoutRouteAgreementRate >= 85.0, `Route rate: ${report.summary.holdoutRouteAgreementRate}`);

      assert.ok(report.summary.holdoutCoverageFamilyRate !== null);
      assert.ok(report.summary.holdoutCoverageFamilyRate >= 80.0, `Family rate: ${report.summary.holdoutCoverageFamilyRate}`);

      assert.ok(report.summary.holdoutProtectionRate !== null);
      assert.ok(report.summary.holdoutProtectionRate >= 80.0, `Protection rate: ${report.summary.holdoutProtectionRate}`);

      assert.strictEqual(report.summary.passesVerificationGates, true);
    });

    test('ignores references without independent coach verification provenance', () => {
      const mockSnaps: SnapMaster[] = [
        {
          snapId: 's1',
          gameId: 'g1',
          ownerId: 'coach_1',
          opponent: 'OPP1',
          passConcept: 'DAGGER',
          coverage: 'COVER 3 SKY'
        } as unknown as SnapMaster
      ];

      const mockRefs: CoachTacticalReference[] = [
        {
          snapId: 's1',
          gameId: 'g1',
          ownerId: 'coach_1',
          passConcept: 'DAGGER',
          coverage: 'COVER 3 SKY',
          partition: 'DEVELOPMENT',
          provenance: 'AI_SYNTHETIC' as any
        }
      ];

      const report = computeTacticalSchemeBenchmark(mockSnaps, mockRefs);
      assert.strictEqual(report.cases.length, 0);
      assert.strictEqual(report.developmentCount, 0);
    });

    test('handles unclassified or missing predictions gracefully without crashing', () => {
      const mockSnaps: SnapMaster[] = [
        {
          snapId: 's1',
          gameId: 'g1',
          ownerId: 'coach_1',
          opponent: 'OPP1',
          passConcept: 'UNKNOWN',
          coverage: null as any,
          protection: 'UNKNOWN'
        } as unknown as SnapMaster
      ];

      const mockRefs: CoachTacticalReference[] = [
        {
          snapId: 's1',
          gameId: 'g1',
          ownerId: 'coach_1',
          passConcept: 'DAGGER',
          coverage: 'COVER 1',
          protection: 'BOB',
          partition: 'HOLDOUT',
          provenance: 'COACH_VERIFIED_INDEPENDENT'
        }
      ];

      const report = computeTacticalSchemeBenchmark(mockSnaps, mockRefs);
      assert.strictEqual(report.holdoutCount, 1);
      assert.strictEqual(report.cases.length, 1);
      assert.strictEqual(report.cases[0].passConceptMatch, false);

      const passMetric = report.metrics.find((m) => m.dimension === 'passConcept' && m.partition === 'HOLDOUT');
      assert.strictEqual(passMetric?.unclassified, 1);
      assert.strictEqual(passMetric?.exactMatch, 0);
      assert.strictEqual(passMetric?.scorable, 0);
      assert.strictEqual(passMetric?.agreementRate, null);
    });

    test('fails verification gates if holdout agreement rate drops below threshold', () => {
      const mockSnaps: SnapMaster[] = [
        {
          snapId: 's1',
          gameId: 'g1',
          ownerId: 'coach_1',
          opponent: 'OPP1',
          passConcept: 'FOUR VERTICALS',
          coverage: 'COVER 0',
          protection: 'EMPTY' as any
        } as unknown as SnapMaster
      ];

      const mockRefs: CoachTacticalReference[] = [
        {
          snapId: 's1',
          gameId: 'g1',
          ownerId: 'coach_1',
          passConcept: 'DAGGER', // Mismatch
          coverage: 'COVER 4 MOD', // Mismatch
          protection: 'FULL SLIDE', // Mismatch
          partition: 'HOLDOUT',
          provenance: 'COACH_VERIFIED_INDEPENDENT'
        }
      ];

      const report = computeTacticalSchemeBenchmark(mockSnaps, mockRefs);
      assert.strictEqual(report.summary.holdoutRouteAgreementRate, 0.0);
      assert.strictEqual(report.summary.passesVerificationGates, false);
    });
  });
});
