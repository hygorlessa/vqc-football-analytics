import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FormationGeometry, SnapMaster } from '../server/types/football';
import {
  canonicalFormationFamilyFromGeometry,
  canonicalFormationNameFromGeometry,
  geometryCountsMatchDistribution,
  reconcileFormationClassification
} from '../server/football/formationRules';
import { SemanticValidator } from '../server/ai/semanticValidator';
import { FILM_TAGGER_SYSTEM_PROMPT } from '../server/prompts/filmTagger';
import { FORMATION_VERIFIER_SYSTEM_PROMPT } from '../server/prompts/formationVerifier';
import { TACTICAL_ANALYST_SYSTEM_PROMPT } from '../server/prompts/tacticalAnalyst';
import { QC_VALIDATOR_SYSTEM_PROMPT } from '../server/prompts/qcValidator';

function geometry(overrides: Partial<FormationGeometry> = {}): FormationGeometry {
  return {
    classificationMoment: 'AT_SNAP',
    preMotionDistribution: 'UNKNOWN',
    atSnapDistribution: 'UNKNOWN',
    eligibleLeft: null,
    eligibleRight: null,
    backfieldEligibleCount: 1,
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

describe('VQC v7.1 Agent Accuracy — Formation & Football Fundamentals', () => {
  it('regression: visible 3x1 geometry is always canonical TRIPS even when Film Tagger claimed Spread', () => {
    const g = geometry({
      atSnapDistribution: '1X3',
      eligibleLeft: 1,
      eligibleRight: 3,
      tripsSide: 'RIGHT'
    });
    assert.equal(canonicalFormationFamilyFromGeometry(g), 'TRIPS');
    const result = reconcileFormationClassification({
      geometry: g,
      claimedFamily: 'SPREAD',
      claimedFormation: 'Spread 2x2',
      claimedConfidence: 'HIGH'
    });
    assert.equal(result.canonicalFamily, 'TRIPS');
    assert.match(result.canonicalFormation, /TRIPS RIGHT/i);
    assert.equal(result.conflict, true);
    assert.equal(result.status, 'CORRECTED');
  });

  it('regression: 2x2 geometry is Doubles / 2x2 and rejects a Trips label', () => {
    const g = geometry({
      atSnapDistribution: '2X2',
      eligibleLeft: 2,
      eligibleRight: 2
    });
    const result = reconcileFormationClassification({
      geometry: g,
      claimedFamily: 'TRIPS',
      claimedFormation: 'Trips Right'
    });
    assert.equal(result.canonicalFamily, 'DOUBLES / 2x2');
    assert.equal(result.conflict, true);
    assert.equal(result.status, 'CORRECTED');
  });


  it('2x1 structure is preserved as numeric family and never promoted to Trips', () => {
    const g = geometry({
      atSnapDistribution: '2X1',
      eligibleLeft: 2,
      eligibleRight: 1
    });
    assert.equal(canonicalFormationFamilyFromGeometry(g), '2x1 / 1x2');
    const result = reconcileFormationClassification({
      geometry: g,
      claimedFamily: 'TRIPS',
      claimedFormation: 'Trips Left'
    });
    assert.equal(result.conflict, true);
    assert.equal(result.canonicalFamily, '2x1 / 1x2');
  });

  it('3x1 Bunch remains Trips family with Bunch presentation', () => {
    const g = geometry({
      atSnapDistribution: '3X1',
      eligibleLeft: 3,
      eligibleRight: 1,
      tripsSide: 'LEFT',
      bunchSide: 'LEFT',
      presentation: 'BUNCH'
    });
    assert.equal(canonicalFormationFamilyFromGeometry(g), 'TRIPS');
    assert.match(canonicalFormationNameFromGeometry(g), /TRIPS LEFT/i);
    assert.match(canonicalFormationNameFromGeometry(g), /BUNCH/i);
  });

  it('Empty is backfield occupancy/family context, not offensive personnel', () => {
    const g = geometry({
      atSnapDistribution: '3X2',
      eligibleLeft: 3,
      eligibleRight: 2,
      backfieldEligibleCount: 0,
      emptyBackfield: true
    });
    assert.equal(canonicalFormationFamilyFromGeometry(g), 'EMPTY');
    const result = SemanticValidator.validateSnapClassifications({
      offensivePersonnel: 'EMPTY' as any,
      backfield: 'OFFSET RIGHT',
      formationGeometry: g
    });
    assert.equal(result.normalizedUpdates.offensivePersonnel, 'UNKNOWN');
    assert.equal(result.normalizedUpdates.backfield, 'EMPTY');
  });

  it('count/distribution mismatch is rejected rather than confidently labeled', () => {
    const g = geometry({
      atSnapDistribution: '2X2',
      eligibleLeft: 1,
      eligibleRight: 3
    });
    assert.equal(geometryCountsMatchDistribution(g), false);
    const result = SemanticValidator.validateSnapClassifications({
      formationFamily: 'DOUBLES / 2x2',
      formation: 'Spread 2x2',
      formationGeometry: g
    });
    assert.equal(result.normalizedUpdates.formationFamily, 'UNKNOWN');
    assert.equal(result.normalizedUpdates.formation, 'UNKNOWN');
    assert.ok(result.warnings.some((w) => w.includes('FORMATION_GEOMETRY_INVALID')));
  });

  it('semantic validator corrects a basic Trips-vs-Spread error deterministically', () => {
    const g = geometry({
      atSnapDistribution: '1X3',
      eligibleLeft: 1,
      eligibleRight: 3,
      tripsSide: 'RIGHT'
    });
    const result = SemanticValidator.validateSnapClassifications({
      formationFamily: 'SPREAD',
      formation: 'Spread 2x2',
      formationGeometry: g
    });
    assert.equal(result.normalizedUpdates.formationFamily, 'TRIPS');
    assert.match(String(result.normalizedUpdates.formation), /TRIPS RIGHT/i);
  });

  it('contested Formation Verifier forces formation back to UNKNOWN', () => {
    const g = geometry({
      atSnapDistribution: '1X3',
      eligibleLeft: 1,
      eligibleRight: 3,
      tripsSide: 'RIGHT'
    });
    const result = SemanticValidator.validateSnapClassifications({
      formationFamily: 'TRIPS',
      formation: 'TRIPS RIGHT',
      formationGeometry: g,
      formationVerification: {
        status: 'CONTESTED',
        agreesWithFilmTagger: false,
        correctedFormationFamily: 'UNKNOWN',
        correctedFormation: 'UNKNOWN',
        geometry: g,
        issues: ['Independent visual census could not resolve alignment'],
        explanation: 'Insufficient visible evidence',
        modelName: 'test-model',
        promptVersion: 'test',
        schemaVersion: '7.1.0',
        evidenceVersion: 1,
        analysisRunId: 'RUN-TEST',
        verifiedAt: new Date().toISOString()
      }
    });
    assert.equal(result.normalizedUpdates.formationFamily, 'UNKNOWN');
    assert.equal(result.normalizedUpdates.formation, 'UNKNOWN');
  });

  it('RUN cannot retain a pass concept or pass protection', () => {
    const result = SemanticValidator.validateSnapClassifications({
      playType: 'RUN',
      passConcept: 'DAGGER',
      protection: '6-MAN'
    });
    assert.equal(result.normalizedUpdates.passConcept, 'UNKNOWN');
    assert.equal(result.normalizedUpdates.protection, 'UNKNOWN');
  });

  it('PASS cannot retain a run-family classification', () => {
    const result = SemanticValidator.validateSnapClassifications({
      playType: 'PASS',
      runFamily: 'INSIDE ZONE'
    });
    assert.equal(result.normalizedUpdates.runFamily, 'UNKNOWN');
  });

  it('all visual agents contain the 7.1 curriculum and the Trips-vs-Spread hard rule', () => {
    const prompts = [
      FILM_TAGGER_SYSTEM_PROMPT,
      FORMATION_VERIFIER_SYSTEM_PROMPT,
      TACTICAL_ANALYST_SYSTEM_PROMPT,
      QC_VALIDATOR_SYSTEM_PROMPT
    ];
    for (const prompt of prompts) {
      assert.match(prompt, /3x1|3X1/);
      assert.match(prompt, /TRIPS/i);
      assert.match(prompt, /SPREAD/i);
      assert.match(prompt, /UNKNOWN/i);
    }
  });
});
