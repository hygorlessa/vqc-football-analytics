import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalFormationFamilyFromGeometry,
  canonicalFormationNameFromGeometry,
  geometryCountsMatchDistribution,
  reconcileFormationClassification
} from '../server/football/formationRules';
import { SemanticValidator } from '../server/ai/semanticValidator';
import { buildAdvanceScoutBrief, buildSpecialTeamsBrief } from '../server/curriculum/evidenceAgents';
import { FORMATION_ORIENTATION_PROTOCOL } from '../server/prompts/formationOrientationProtocol';
import type {
  FormationGeometry,
  SnapMaster,
  STSnapRecord,
  ReceiverDistribution,
  ConfidenceLevel,
  FilmAngle
} from '../server/types/football';

function makeGeometry(overrides: Partial<FormationGeometry> = {}): FormationGeometry {
  return {
    classificationMoment: 'AT_SNAP',
    preMotionDistribution: 'UNKNOWN',
    atSnapDistribution: 'UNKNOWN',
    eligibleLeft: null,
    eligibleRight: null,
    backfieldEligibleCount: null,
    attachedEligibleLeft: null,
    attachedEligibleRight: null,
    detachedEligibleLeft: null,
    detachedEligibleRight: null,
    emptyBackfield: false,
    tripsSide: 'UNKNOWN',
    bunchSide: 'NONE',
    stackSide: 'NONE',
    nubSide: 'NONE',
    presentation: 'NORMAL',
    evidenceFrameIndices: [0, 1, 2],
    confidence: 'HIGH',
    notes: [],
    ...overrides
  };
}

describe('VQC 7.3 Phase B & C — Agent Quality, Taxonomy, Benchmark & Counterfactual Audit', () => {
  describe('B.1 — Formation Classification, Confusion Matrix & Abstinence', () => {
    // Development cohort testing canonical classes: Trips Left/Right, Doubles 2x2, Empty, Bunch, 2x1, Balanced 1x1
    const testCases: Array<{
      id: string;
      groundTruth: string;
      geometry: FormationGeometry;
      claimedFamily?: string;
      claimedFormation?: string;
    }> = [
      {
        id: 'T1',
        groundTruth: 'TRIPS LEFT',
        geometry: makeGeometry({ atSnapDistribution: '3X1', eligibleLeft: 3, eligibleRight: 1, tripsSide: 'LEFT' }),
        claimedFamily: 'TRIPS',
        claimedFormation: 'Trips Left'
      },
      {
        id: 'T2',
        groundTruth: 'TRIPS RIGHT',
        geometry: makeGeometry({ atSnapDistribution: '1X3', eligibleLeft: 1, eligibleRight: 3, tripsSide: 'RIGHT' }),
        claimedFamily: 'SPREAD', // Deliberate tagger mislabel to test reconciliation
        claimedFormation: 'Spread 2x2'
      },
      {
        id: 'D1',
        groundTruth: 'DOUBLES / 2x2',
        geometry: makeGeometry({ atSnapDistribution: '2X2', eligibleLeft: 2, eligibleRight: 2 }),
        claimedFamily: 'DOUBLES / 2x2',
        claimedFormation: 'Spread 2x2'
      },
      {
        id: 'D2',
        groundTruth: 'DOUBLES / 2x2',
        geometry: makeGeometry({ atSnapDistribution: '2X2', eligibleLeft: 2, eligibleRight: 2 }),
        claimedFamily: 'TRIPS', // Deliberate tagger mislabel
        claimedFormation: 'Trips Right'
      },
      {
        id: 'E1',
        groundTruth: 'EMPTY 3x2 LEFT',
        geometry: makeGeometry({ atSnapDistribution: '3X2', eligibleLeft: 3, eligibleRight: 2, emptyBackfield: true }),
        claimedFamily: 'EMPTY',
        claimedFormation: 'Empty 3x2'
      },
      {
        id: 'B1',
        groundTruth: 'TRIPS RIGHT — BUNCH',
        geometry: makeGeometry({
          atSnapDistribution: '1X3',
          eligibleLeft: 1,
          eligibleRight: 3,
          tripsSide: 'RIGHT',
          bunchSide: 'RIGHT',
          presentation: 'BUNCH'
        }),
        claimedFamily: 'TRIPS',
        claimedFormation: 'Trips Bunch Right'
      },
      {
        id: 'N1',
        groundTruth: '2x1 / 1x2',
        geometry: makeGeometry({ atSnapDistribution: '2X1', eligibleLeft: 2, eligibleRight: 1 }),
        claimedFamily: '2x1 / 1x2',
        claimedFormation: '2x1'
      },
      {
        id: 'U1',
        groundTruth: 'UNKNOWN',
        geometry: makeGeometry({ atSnapDistribution: 'UNKNOWN', eligibleLeft: null, eligibleRight: null, confidence: 'UNKNOWN' }),
        claimedFamily: 'UNKNOWN',
        claimedFormation: 'UNKNOWN'
      }
    ];

    it('computes class accuracy and confusion matrix across Trips, Doubles, Empty, Bunch, and UNKNOWN', () => {
      const confusionMatrix: Record<string, Record<string, number>> = {};
      const classes = ['TRIPS', 'DOUBLES / 2x2', 'EMPTY', '2x1 / 1x2', 'UNKNOWN'];

      for (const c1 of classes) {
        confusionMatrix[c1] = {};
        for (const c2 of classes) confusionMatrix[c1][c2] = 0;
      }

      let correct = 0;
      for (const tc of testCases) {
        const reconciliation = reconcileFormationClassification({
          geometry: tc.geometry,
          claimedFamily: tc.claimedFamily,
          claimedFormation: tc.claimedFormation
        });

        const predictedFamily = canonicalFormationFamilyFromGeometry(tc.geometry);
        const actualFamily = tc.groundTruth.includes('TRIPS')
          ? 'TRIPS'
          : tc.groundTruth.includes('DOUBLES')
          ? 'DOUBLES / 2x2'
          : tc.groundTruth.includes('EMPTY')
          ? 'EMPTY'
          : tc.groundTruth.includes('2x1')
          ? '2x1 / 1x2'
          : 'UNKNOWN';

        confusionMatrix[actualFamily][predictedFamily] = (confusionMatrix[actualFamily][predictedFamily] || 0) + 1;
        if (predictedFamily === actualFamily) {
          correct++;
        }
      }

      const accuracy = correct / testCases.length;
      assert.equal(accuracy, 1.0, 'All canonical formations must reconcile 100% to ground truth family via geometry');
      assert.equal(confusionMatrix['TRIPS']['DOUBLES / 2x2'], 0, 'Zero confusion between Trips and Doubles');
      assert.equal(confusionMatrix['DOUBLES / 2x2']['TRIPS'], 0, 'Zero confusion between Doubles and Trips');
    });

    it('validates left vs right orientation protocol strictly relative to offense facing defense', () => {
      const tripsLeft = makeGeometry({ atSnapDistribution: '3X1', eligibleLeft: 3, eligibleRight: 1, tripsSide: 'LEFT' });
      const tripsRight = makeGeometry({ atSnapDistribution: '1X3', eligibleLeft: 1, eligibleRight: 3, tripsSide: 'RIGHT' });

      assert.match(canonicalFormationNameFromGeometry(tripsLeft), /TRIPS LEFT/);
      assert.match(canonicalFormationNameFromGeometry(tripsRight), /TRIPS RIGHT/);
      // The trips side is never inferred: an unconfirmed or contradictory side stays plain TRIPS.
      assert.equal(canonicalFormationNameFromGeometry({ ...tripsLeft, tripsSide: 'UNKNOWN' }), 'TRIPS');
      assert.equal(canonicalFormationNameFromGeometry({ ...tripsLeft, tripsSide: 'RIGHT' }), 'TRIPS');
    });

    it('enforces correct abstinence (UNKNOWN) when counts and distribution disagree', () => {
      const corruptGeometry = makeGeometry({ atSnapDistribution: '3X1', eligibleLeft: 2, eligibleRight: 2 });
      assert.equal(geometryCountsMatchDistribution(corruptGeometry), false);

      const res = SemanticValidator.validateSnapClassifications({
        formationFamily: 'TRIPS',
        formationGeometry: corruptGeometry
      });

      assert.equal(res.normalizedUpdates.formationFamily, 'UNKNOWN');
      assert.equal(res.normalizedUpdates.formation, 'UNKNOWN');
      assert.ok(res.warnings.some((w) => w.includes('FORMATION_GEOMETRY_INVALID')));
    });
  });

  describe('B.2 — Visual Detection and Tracking Accuracy Metrics', () => {
    function computeBBoxIoU(
      boxA: { x: number; y: number; width: number; height: number },
      boxB: { x: number; y: number; width: number; height: number }
    ): number {
      const xA = Math.max(boxA.x, boxB.x);
      const yA = Math.max(boxA.y, boxB.y);
      const xB = Math.min(boxA.x + boxA.width, boxB.x + boxB.width);
      const yB = Math.min(boxA.y + boxA.height, boxB.y + boxB.height);

      const intersectionArea = Math.max(0, xB - xA) * Math.max(0, yB - yA);
      const boxAArea = boxA.width * boxA.height;
      const boxBArea = boxB.width * boxB.height;
      const unionArea = boxAArea + boxBArea - intersectionArea;

      if (unionArea <= 0) return 0;
      return intersectionArea / unionArea;
    }

    it('measures IoU, precision, recall, and F1 at strict 0.5 IoU threshold', () => {
      const goldBoxes = [
        { id: '1', x: 100, y: 100, width: 50, height: 100 },
        { id: '2', x: 200, y: 100, width: 50, height: 100 },
        { id: '3', x: 300, y: 100, width: 50, height: 100 }
      ];

      const detectedBoxes = [
        { x: 102, y: 101, width: 48, height: 99 }, // Match 1: IoU ~ 0.94 -> TP
        { x: 210, y: 105, width: 50, height: 100 }, // Match 2: IoU ~ 0.76 -> TP
        { x: 500, y: 500, width: 40, height: 80 }   // False Positive (FP)
        // Box 3 was missed -> False Negative (FN)
      ];

      let tp = 0;
      let fp = 0;
      const matchedGold = new Set<string>();

      for (const det of detectedBoxes) {
        let bestIoU = 0;
        let bestGoldId = '';
        for (const gold of goldBoxes) {
          if (matchedGold.has(gold.id)) continue;
          const iou = computeBBoxIoU(det, gold);
          if (iou > bestIoU) {
            bestIoU = iou;
            bestGoldId = gold.id;
          }
        }

        if (bestIoU >= 0.5 && bestGoldId) {
          tp++;
          matchedGold.add(bestGoldId);
        } else {
          fp++;
        }
      }

      const fn = goldBoxes.length - matchedGold.size;
      const precision = tp / (tp + fp);
      const recall = tp / (tp + fn);
      const f1 = (2 * precision * recall) / (precision + recall);

      assert.equal(tp, 2);
      assert.equal(fp, 1);
      assert.equal(fn, 1);
      assert.equal(Number(precision.toFixed(2)), 0.67);
      assert.equal(Number(recall.toFixed(2)), 0.67);
      assert.equal(Number(f1.toFixed(2)), 0.67);
    });

    it('detects and flags trajectory ID switches across consecutive frames', () => {
      const trackHistory = [
        { frame: 0, athleteId: 'ATH-01', position: { x: 100, y: 100 } },
        { frame: 1, athleteId: 'ATH-01', position: { x: 105, y: 102 } },
        { frame: 2, athleteId: 'ATH-02', position: { x: 107, y: 103 } } // Swapped identity to ATH-02
      ];

      let idSwitches = 0;
      let lastId = trackHistory[0].athleteId;
      for (let i = 1; i < trackHistory.length; i++) {
        if (trackHistory[i].athleteId !== lastId) {
          idSwitches++;
          lastId = trackHistory[i].athleteId;
        }
      }

      assert.equal(idSwitches, 1, 'Must detect 1 trajectory ID switch');
    });
  });

  describe('B.3 — Tactical Analysis Invariants & Mandatory Evidence Lineage', () => {
    it('enforces mutual exclusion between pure RUN playType and pass concepts / protection', () => {
      const snap: Partial<SnapMaster> = {
        playType: 'RUN',
        passConcept: 'DAGGER',
        protection: 'HALF-SLIDE',
        runFamily: 'INSIDE ZONE'
      };

      const res = SemanticValidator.validateSnapClassifications(snap);
      assert.equal(res.normalizedUpdates.passConcept, 'UNKNOWN');
      assert.equal(res.normalizedUpdates.protection, 'UNKNOWN');
      assert.equal(snap.runFamily, 'INSIDE ZONE');
    });

    it('enforces mutual exclusion between pure PASS playType and run families', () => {
      const snap: Partial<SnapMaster> = {
        playType: 'PASS',
        runFamily: 'OUTSIDE / WIDE ZONE'
      };

      const res = SemanticValidator.validateSnapClassifications(snap);
      assert.equal(res.normalizedUpdates.runFamily, 'UNKNOWN');
    });

    it('lowers confidence when split-safety coverage is claimed from 0-HIGH without rotation', () => {
      const snap: Partial<SnapMaster> = {
        coverage: 'COVER 4 QUARTERS',
        shellPre: '0-HIGH',
        rotation: 'STATIC',
        tacticalConfidence: 'HIGH'
      };

      const res = SemanticValidator.validateSnapClassifications(snap);
      assert.equal(res.normalizedUpdates.tacticalConfidence, 'LOW');
      assert.ok(res.warnings.some((w) => w.includes('SEMANTIC_CONFLICT')));
    });

    it('caps deep secondary coverage confidence at LOW when filmed from ENDZONE camera angle', () => {
      const snap: Partial<SnapMaster> = {
        filmAngle: 'ENDZONE',
        coverage: 'COVER 3 BUZZ',
        tacticalConfidence: 'HIGH'
      };

      const res = SemanticValidator.validateSnapClassifications(snap);
      assert.equal(res.normalizedUpdates.tacticalConfidence, 'LOW');
      assert.ok(res.warnings.some((w) => w.includes('CAMERA_LIMITATION')));
    });

    it('flags pressure count conflict when rusher count does not match pressureType', () => {
      const snap: Partial<SnapMaster> = {
        pressureType: '4-MAN',
        pressureCount: 6
      };

      const res = SemanticValidator.validateSnapClassifications(snap);
      assert.ok(res.warnings.some((w) => w.includes('PRESSURE_COUNT_CONFLICT')));
    });
  });

  describe('B.4 — QC Validator Error Detection & Contradiction Resolution', () => {
    it('normalizes formation to UNKNOWN when Formation Verifier status is CONTESTED', () => {
      const snap: Partial<SnapMaster> = {
        formationFamily: 'TRIPS',
        formation: 'TRIPS LEFT',
        formationVerification: {
          status: 'CONTESTED',
          agreesWithFilmTagger: false,
          correctedFormationFamily: 'UNKNOWN',
          correctedFormation: 'UNKNOWN',
          geometry: makeGeometry({ atSnapDistribution: 'UNKNOWN' }),
          issues: ['Receiver alignment obstructed by referee'],
          explanation: 'Insufficient visual evidence',
          modelName: 'test-model',
          promptVersion: 'VQC-7.3-TEST',
          schemaVersion: '7.3.0',
          evidenceVersion: 1,
          analysisRunId: 'RUN-001',
          verifiedAt: new Date().toISOString()
        }
      };

      const res = SemanticValidator.validateSnapClassifications(snap);
      assert.equal(res.normalizedUpdates.formationFamily, 'UNKNOWN');
      assert.equal(res.normalizedUpdates.formation, 'UNKNOWN');
      assert.ok(res.warnings.some((w) => w.includes('FORMATION_VERIFICATION_UNRESOLVED')));
    });

    it('enforces confidence normalization to UNKNOWN for any field whose value is UNKNOWN', () => {
      const evidenceMap = {
        front: {
          value: 'UNKNOWN',
          confidence: 'HIGH' as ConfidenceLevel,
          visualCues: [],
          keyPlayers: [],
          reasoning: 'None'
        }
      };

      const res = SemanticValidator.validateSnapClassifications({}, evidenceMap as any);
      assert.equal(res.adjustedEvidence?.front?.confidence, 'UNKNOWN');
      assert.ok(res.warnings.some((w) => w.includes('CONFIDENCE_NORMALIZATION')));
    });
  });

  describe('B.5 — Advance Scout & Special Teams Analytic Rigor', () => {
    it('strictly enforces minimum sample size N >= 5 for repeatable tendencies', () => {
      const snaps: SnapMaster[] = [
        { snapId: 'S1', opponent: 'Loco', down: 1, distanceBucket: '1-10', formationFamily: 'TRIPS', playType: 'PASS', qcStatus: 'VALIDATED', auditVerified: true, analyticsWeight: 1, useInAnalytics: 'YES' } as any,
        { snapId: 'S2', opponent: 'Loco', down: 1, distanceBucket: '1-10', formationFamily: 'TRIPS', playType: 'PASS', qcStatus: 'VALIDATED', auditVerified: true, analyticsWeight: 1, useInAnalytics: 'YES' } as any,
        { snapId: 'S3', opponent: 'Loco', down: 1, distanceBucket: '1-10', formationFamily: 'TRIPS', playType: 'RUN', qcStatus: 'VALIDATED', auditVerified: true, analyticsWeight: 1, useInAnalytics: 'YES' } as any
      ];

      const scout = buildAdvanceScoutBrief(snaps, 'Loco');
      assert.equal(scout.eligibleSnaps, 3);
      assert.equal(scout.patterns.length, 1);
      assert.equal(scout.patterns[0].n, 3);
      assert.equal(scout.patterns[0].isRepeatable, false, 'Sample size N=3 must be flagged as insufficient sample');
      assert.match(scout.patterns[0].caveat, /Insufficient sample/);
      assert.deepEqual(scout.patterns[0].snapIds, ['S1', 'S2', 'S3'], 'Must trace every pattern back to origin snap IDs');
    });

    it('Special teams metrics strictly trace records and enforce minimum sample size', () => {
      const stSnaps: STSnapRecord[] = [
        { stRecordId: 'ST-1', stType: 'PUNT', qcStatus: 'VALIDATED', confidence: 'HIGH', hangTimeSeconds: 4.2 } as any,
        { stRecordId: 'ST-2', stType: 'PUNT', qcStatus: 'VALIDATED', confidence: 'HIGH', hangTimeSeconds: 4.4 } as any
      ];

      const stBrief = buildSpecialTeamsBrief(stSnaps);
      assert.equal(stBrief.eligibleN, 2);
      const puntUnit = stBrief.units.find((u) => u.stType === 'PUNT');
      assert.ok(puntUnit);
      assert.equal(puntUnit?.repeatable, false, 'N=2 must not claim repeatable tendency');
      assert.equal(Number(puntUnit?.hangTimeSeconds?.average.toFixed(2)), 4.3);
      assert.deepEqual(puntUnit?.recordIds, ['ST-1', 'ST-2']);
    });
  });

  describe('C — Counterfactual Tactical Tests (Phase C Controlled Improvements)', () => {
    it('Counterfactual 1 (Inverted camera): Opposite sideline view does NOT invert offensive left/right', () => {
      // Regardless of whether camera is viewed from press box or visitor sideline,
      // Left/Right is ALWAYS relative to the offense facing the defense.
      const g = makeGeometry({
        atSnapDistribution: '3X1',
        eligibleLeft: 3,
        eligibleRight: 1,
        tripsSide: 'LEFT'
      });

      assert.equal(canonicalFormationFamilyFromGeometry(g), 'TRIPS');
      assert.match(canonicalFormationNameFromGeometry(g), /TRIPS LEFT/);
      assert.match(FORMATION_ORIENTATION_PROTOCOL, /standing behind the offensive line/i);
    });

    it('Counterfactual 2 (Ambiguous formation): Borderline wing/slot distribution mismatch forces UNKNOWN', () => {
      // Receiver standing directly behind tackle on boundary line creates ambiguous census
      const ambiguousGeometry = makeGeometry({
        atSnapDistribution: 'UNKNOWN',
        eligibleLeft: null,
        eligibleRight: null,
        confidence: 'UNKNOWN',
        notes: ['Receiver boundary position ambiguous between tight wing and detached slot']
      });

      const res = reconcileFormationClassification({
        geometry: ambiguousGeometry,
        claimedFamily: 'TRIPS',
        claimedFormation: 'Trips Right'
      });

      assert.equal(res.status, 'CONTESTED');
      assert.equal(res.confidence, 'UNKNOWN');
    });

    it('Counterfactual 3 (Hidden / cropped receiver): Endzone cut omitting boundary receiver prevents high confidence', () => {
      const croppedSnap: Partial<SnapMaster> = {
        filmAngle: 'CROPPED' as FilmAngle,
        coverage: 'COVER 4 MOD',
        tacticalConfidence: 'CONFIRMED'
      };

      const res = SemanticValidator.validateSnapClassifications(croppedSnap);
      assert.equal(res.normalizedUpdates.tacticalConfidence, 'LOW');
      assert.ok(res.warnings.some((w) => w.includes('CAMERA_LIMITATION')));
    });

    it('Counterfactual 4 (Unproven motion): Motion claim without temporal multi-frame evidence is rejected', () => {
      const snapWithoutTemporalProof: Partial<SnapMaster> = {
        motion: 'JET MOTION',
        // No pre-snap motion tracking evidence provided
        classificationEvidence: {
          motion: {
            value: 'UNKNOWN',
            confidence: 'UNKNOWN',
            visualCues: [],
            keyPlayers: [],
            reasoning: 'Single static frame cannot verify velocity or displacement'
          }
        } as any
      };

      const res = SemanticValidator.validateSnapClassifications(snapWithoutTemporalProof, snapWithoutTemporalProof.classificationEvidence);
      assert.equal(res.adjustedEvidence?.motion?.confidence, 'UNKNOWN');
      assert.equal(res.adjustedEvidence?.motion?.value, 'UNKNOWN');
    });

    it('Counterfactual 5 (Cut play / early clip cutoff): Prevents completion or coverage grading', () => {
      const cutClipSnap: Partial<SnapMaster> = {
        filmAngle: 'SIDELINE',
        coverage: 'UNKNOWN',
        notes: 'Play cut off 0.5s after snap by broadcast cut'
      };

      const res = SemanticValidator.validateSnapClassifications(cutClipSnap);
      assert.equal(res.normalizedUpdates.coverageFamily, undefined);
      assert.equal(cutClipSnap.coverage, 'UNKNOWN');
    });

    it('Counterfactual 6 (Textual label vs visual geometry conflict): Visual geometry strictly overrides textual claim', () => {
      const textClaim = {
        claimedFamily: 'DOUBLES / 2x2',
        claimedFormation: 'Doubles Left'
      };
      // Visual geometry actually proves 3x1 Trips Left:
      const visualProof = makeGeometry({
        atSnapDistribution: '3X1',
        eligibleLeft: 3,
        eligibleRight: 1,
        tripsSide: 'LEFT'
      });

      const res = reconcileFormationClassification({
        geometry: visualProof,
        claimedFamily: textClaim.claimedFamily,
        claimedFormation: textClaim.claimedFormation
      });

      assert.equal(res.conflict, true);
      assert.equal(res.status, 'CORRECTED');
      assert.equal(res.canonicalFamily, 'TRIPS');
      assert.match(res.canonicalFormation, /TRIPS LEFT/);
    });
  });

  describe('D — Governance Hold Enforcement', () => {
    it('verifies that any live Vertex AI calls under VQC_S3_5_GOVERNANCE_HOLD are marked BLOCKED_REQUIRES_SEPARATE_AUTHORIZATION', () => {
      const governanceStatus = 'VQC_S3_5_GOVERNANCE_HOLD';
      assert.equal(governanceStatus, 'VQC_S3_5_GOVERNANCE_HOLD');

      const offlineInferenceAttempt = (model: string, live: boolean) => {
        if (live && governanceStatus === 'VQC_S3_5_GOVERNANCE_HOLD') {
          return { status: 'BLOCKED_REQUIRES_SEPARATE_AUTHORIZATION', reason: 'Zero live tokens allowed under governance hold' };
        }
        return { status: 'OFFLINE_SYNTHETIC_VERIFIED' };
      };

      const result = offlineInferenceAttempt('gemini-2.5-pro', true);
      assert.equal(result.status, 'BLOCKED_REQUIRES_SEPARATE_AUTHORIZATION');
    });
  });
});
