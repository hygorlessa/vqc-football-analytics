import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormationGeometry } from '../server/types/football';
import {
  assessQcFormationRecount,
  assessFormationGeometry,
  canonicalFormationNameFromGeometry,
  compareFormationGeometries,
  decideFormationVerification
} from '../server/football/formationRules';
import { FormationGeometrySchema } from '../server/schemas/footballSchemas';
import { SemanticValidator } from '../server/ai/semanticValidator';
import { inspectFormationGeometry } from '../server/analytics/formationCoachComparison';
import { FILM_TAGGER_SYSTEM_PROMPT } from '../server/prompts/filmTagger';
import { FORMATION_VERIFIER_SYSTEM_PROMPT } from '../server/prompts/formationVerifier';
import { TACTICAL_ANALYST_SYSTEM_PROMPT } from '../server/prompts/tacticalAnalyst';
import { QC_VALIDATOR_SYSTEM_PROMPT } from '../server/prompts/qcValidator';

function geometry(overrides: Partial<FormationGeometry> = {}): FormationGeometry {
  return {
    classificationMoment: 'AT_SNAP',
    preMotionDistribution: 'UNKNOWN',
    atSnapDistribution: '3X1',
    eligibleLeft: 3,
    eligibleRight: 1,
    backfieldEligibleCount: 1,
    attachedEligibleLeft: 1,
    attachedEligibleRight: 0,
    detachedEligibleLeft: 2,
    detachedEligibleRight: 1,
    emptyBackfield: false,
    tripsSide: 'LEFT',
    bunchSide: 'NONE',
    stackSide: 'NONE',
    nubSide: 'NONE',
    presentation: 'NORMAL',
    evidenceFrameIndices: [2],
    confidence: 'HIGH',
    notes: [],
    ...overrides
  };
}

describe('VQC 7.4 coach nomenclature preservation', () => {
  it('keeps TREY on 3x1 geometry with attached TE instead of erasing it to plain TRIPS', () => {
    const result = SemanticValidator.validateSnapClassifications({
      formationFamily: 'TREY',
      formation: 'TREY LEFT',
      formationGeometry: geometry()
    });
    assert.equal(result.normalizedUpdates.formationFamily, 'TRIPS');
    assert.equal(result.normalizedUpdates.formation, 'TRIPS LEFT · TREY');
  });

  it('accepts SPREAD on 2x2 geometry without a conflict warning', () => {
    const g = geometry({
      atSnapDistribution: '2X2', eligibleLeft: 2, eligibleRight: 2,
      attachedEligibleLeft: 0, detachedEligibleLeft: 2, detachedEligibleRight: 2, tripsSide: 'NONE'
    });
    const result = SemanticValidator.validateSnapClassifications({
      formationFamily: 'SPREAD', formation: 'SPREAD 2x2', formationGeometry: g
    });
    assert.equal(result.normalizedUpdates.formationFamily, 'DOUBLES / 2x2');
    assert.match(String(result.normalizedUpdates.formation), /SPREAD/);
    assert.ok(!result.warnings.some((w) => w.includes('FORMATION_FAMILY_NORMALIZED')));
  });

  it('still rejects SPREAD on 3x1 geometry', () => {
    const result = SemanticValidator.validateSnapClassifications({
      formationFamily: 'SPREAD', formation: 'Spread', formationGeometry: geometry()
    });
    assert.equal(result.normalizedUpdates.formation, 'TRIPS LEFT');
    assert.ok(result.warnings.some((w) => w.includes('FORMATION_GEOMETRY_CONFLICT')));
  });
});

describe('VQC 7.3.5 role-agnostic formation census', () => {
  it('keeps 21P Trips when a back is displaced and the attached TE is the third threat', () => {
    const result = SemanticValidator.validateSnapClassifications({
      offensivePersonnel: '21P',
      formationFamily: 'PRO SET',
      formation: 'Split Backs',
      backfield: 'OFFSET RIGHT',
      formationGeometry: geometry()
    });

    assert.equal(assessFormationGeometry(geometry()).classifiable, true);
    assert.equal(result.normalizedUpdates.formationFamily, 'TRIPS');
    assert.equal(result.normalizedUpdates.formation, 'TRIPS LEFT');
    assert.equal(result.normalizedUpdates.offensivePersonnel, undefined);
  });

  it('keeps 20P Trips when a flexed RB is counted by alignment rather than roster role', () => {
    const g = geometry({
      attachedEligibleLeft: 0,
      detachedEligibleLeft: 3
    });
    const result = SemanticValidator.validateSnapClassifications({
      offensivePersonnel: '20P',
      formationFamily: 'TRIPS',
      formation: 'TRIPS LEFT',
      formationGeometry: g
    });

    assert.equal(assessFormationGeometry(g).classifiable, true);
    assert.equal(result.normalizedUpdates.formationFamily, 'TRIPS');
  });

  it('keeps two-back 21P at 2x1 when both backs remain in the backfield', () => {
    const g = geometry({
      atSnapDistribution: '2X1',
      eligibleLeft: 2,
      eligibleRight: 1,
      backfieldEligibleCount: 2,
      attachedEligibleLeft: 1,
      detachedEligibleLeft: 1,
      tripsSide: 'NONE'
    });
    const result = SemanticValidator.validateSnapClassifications({
      offensivePersonnel: '21P',
      formationFamily: 'TRIPS',
      formation: 'TRIPS LEFT',
      formationGeometry: g
    });

    assert.equal(assessFormationGeometry(g).classifiable, true);
    assert.equal(result.normalizedUpdates.formationFamily, '2x1 / 1x2');
    assert.equal(result.normalizedUpdates.formation, '2x1');
  });

  for (const [distribution, left, right, side] of [
    ['3X0', 3, 0, 'LEFT'],
    ['0X3', 0, 3, 'RIGHT']
  ] as const) {
    it(`keeps two-back 21P Trips on a ${distribution} surface`, () => {
      const g = geometry({
        atSnapDistribution: distribution,
        eligibleLeft: left,
        eligibleRight: right,
        backfieldEligibleCount: 2,
        attachedEligibleLeft: side === 'LEFT' ? 1 : 0,
        attachedEligibleRight: side === 'RIGHT' ? 1 : 0,
        detachedEligibleLeft: side === 'LEFT' ? 2 : 0,
        detachedEligibleRight: side === 'RIGHT' ? 2 : 0,
        tripsSide: side
      });
      const parsed = FormationGeometrySchema.safeParse(g);
      const result = SemanticValidator.validateSnapClassifications({
        offensivePersonnel: '21P',
        formationFamily: '2-BACK',
        formation: 'Split Backs',
        formationGeometry: g
      });

      assert.equal(parsed.success, true);
      assert.equal(assessFormationGeometry(g).classifiable, true);
      assert.equal(result.normalizedUpdates.formationFamily, 'TRIPS');
      assert.equal(result.normalizedUpdates.formation, `TRIPS ${side}`);
    });
  }

  it('accepts attached TEs in 12P Trips and displaced backs in 21P Empty', () => {
    const twelvePersonnel = geometry({
      attachedEligibleRight: 1,
      detachedEligibleRight: 0
    });
    const emptyTwentyOne = geometry({
      atSnapDistribution: '3X2',
      eligibleRight: 2,
      backfieldEligibleCount: 0,
      attachedEligibleRight: 0,
      detachedEligibleRight: 2,
      emptyBackfield: true,
      tripsSide: 'NONE'
    });

    assert.equal(assessFormationGeometry(twelvePersonnel).classifiable, true);
    assert.equal(assessFormationGeometry(emptyTwentyOne).classifiable, true);
    const result = SemanticValidator.validateSnapClassifications({
      offensivePersonnel: '21P',
      backfield: 'SPLIT BACKS',
      formationGeometry: emptyTwentyOne
    });
    assert.equal(result.normalizedUpdates.formationFamily, 'EMPTY');
    assert.match(String(result.normalizedUpdates.formation), /EMPTY 3x2 LEFT/i);
    assert.equal(result.normalizedUpdates.backfield, 'EMPTY');
    assert.equal(result.normalizedUpdates.offensivePersonnel, undefined);
  });

  const invalidCases: Array<{
    name: string;
    geometry: FormationGeometry;
    issue: string;
  }> = [
    {
      name: 'six non-QB eligibles caused by treating the 21P digit as a backfield count',
      geometry: geometry({ backfieldEligibleCount: 2 }),
      issue: 'ELIGIBLE_TOTAL_MISMATCH'
    },
    {
      name: 'unsupported four-eligible jumbo surface without an explicit eligibility contract',
      geometry: geometry({
        atSnapDistribution: '2X1',
        eligibleLeft: 2,
        detachedEligibleLeft: 1,
        tripsSide: 'NONE'
      }),
      issue: 'ELIGIBLE_TOTAL_MISMATCH'
    },
    {
      name: 'missing backfield census',
      geometry: geometry({ backfieldEligibleCount: null }),
      issue: 'MISSING_BACKFIELD_COUNT'
    },
    {
      name: 'attached and detached players double-count one side',
      geometry: geometry({ attachedEligibleLeft: 2, detachedEligibleLeft: 2 }),
      issue: 'SIDE_COMPONENT_MISMATCH'
    },
    {
      name: 'Empty flag conflicts with a remaining back',
      geometry: geometry({
        atSnapDistribution: '3X1',
        backfieldEligibleCount: 1,
        emptyBackfield: true
      }),
      issue: 'EMPTY_BACKFIELD_CONFLICT'
    },
    {
      name: 'Trips side conflicts with the offense-relative distribution',
      geometry: geometry({ tripsSide: 'RIGHT' }),
      issue: 'TRIPS_SIDE_MISMATCH'
    },
    {
      name: 'distribution conflicts with explicit side counts',
      geometry: geometry({ atSnapDistribution: '2X2' }),
      issue: 'DISTRIBUTION_COUNT_MISMATCH'
    },
    {
      name: 'no at-snap frame citation',
      geometry: geometry({ evidenceFrameIndices: [] }),
      issue: 'MISSING_FRAME_EVIDENCE'
    }
  ];

  for (const testCase of invalidCases) {
    it(`fails closed for ${testCase.name}`, () => {
      const assessment = assessFormationGeometry(testCase.geometry);
      assert.equal(assessment.classifiable, false);
      assert.ok(assessment.issues.includes(testCase.issue as never));

      const result = SemanticValidator.validateSnapClassifications({
        formationFamily: 'TRIPS',
        formation: 'TRIPS LEFT',
        backfield: 'SPLIT BACKS',
        formationGeometry: testCase.geometry
      });
      assert.equal(result.normalizedUpdates.formationFamily, 'UNKNOWN');
      assert.equal(result.normalizedUpdates.formation, 'UNKNOWN');
      assert.equal(result.normalizedUpdates.backfield, undefined);
      assert.ok(result.warnings.some((warning) => warning.includes(testCase.issue)));
    });
  }

  it('does not invent a Trips side when orientation is unresolved', () => {
    const g = geometry({ tripsSide: 'UNKNOWN' });
    assert.equal(assessFormationGeometry(g).classifiable, true);
    assert.equal(canonicalFormationNameFromGeometry(g), 'TRIPS');
  });

  it('does not silently repair a pre-snap classification moment to AT_SNAP', () => {
    const raw = {
      ...geometry(),
      classificationMoment: 'PRE_SNAP'
    };
    assert.equal(FormationGeometrySchema.safeParse(raw).success, false);
    assert.ok(assessFormationGeometry(raw as never).issues.includes('INVALID_CLASSIFICATION_MOMENT'));
  });

  it('fails closed when a specific formation label has no geometry', () => {
    const result = SemanticValidator.validateSnapClassifications({
      formationFamily: 'TRIPS',
      formation: 'TRIPS LEFT'
    });
    assert.equal(result.normalizedUpdates.formationFamily, 'UNKNOWN');
    assert.equal(result.normalizedUpdates.formation, 'UNKNOWN');
    assert.ok(result.warnings.some((warning) => warning.includes('MISSING_GEOMETRY')));

    const unknown = SemanticValidator.validateSnapClassifications({
      formationFamily: 'UNKNOWN',
      formation: 'UNKNOWN'
    });
    assert.equal(unknown.warnings.some((warning) => warning.includes('MISSING_GEOMETRY')), false);
  });

  for (const [name, malformed, issue] of [
    ['non-numeric attached component', { attachedEligibleLeft: '1' }, 'INVALID_SIDE_COMPONENT'],
    ['out-of-range attached component', { attachedEligibleLeft: 4 }, 'INVALID_SIDE_COMPONENT'],
    ['out-of-range evidence frame', { evidenceFrameIndices: [999] }, 'INVALID_FRAME_EVIDENCE'],
    ['mixed evidence frame types', { evidenceFrameIndices: [2, 'bad'] }, 'INVALID_FRAME_EVIDENCE']
  ] as const) {
    it(`rejects raw malformed geometry: ${name}`, () => {
      const raw = { ...geometry(), ...malformed };
      const assessment = assessFormationGeometry(raw as never);
      assert.equal(FormationGeometrySchema.safeParse(raw).success, false);
      assert.equal(assessment.classifiable, false);
      assert.ok(assessment.issues.includes(issue as never));
      assert.notEqual(inspectFormationGeometry(raw).kind, 'USABLE');
    });
  }

  it('rejects same-family left/right mismatches in verifier and QC decisions', () => {
    const left = geometry();
    const right = geometry({
      atSnapDistribution: '1X3',
      eligibleLeft: 1,
      eligibleRight: 3,
      attachedEligibleLeft: 0,
      attachedEligibleRight: 1,
      detachedEligibleLeft: 1,
      detachedEligibleRight: 2,
      tripsSide: 'RIGHT'
    });

    assert.equal(compareFormationGeometries(left, right).status, 'DISAGREE');
    const verifier = decideFormationVerification({
      verifierGeometry: right,
      taggerGeometry: left,
      modelStatus: 'VERIFIED'
    });
    assert.equal(verifier.status, 'CONTESTED', 'two disagreeing AI censuses are contested, never a silent correction');
    assert.equal(verifier.agreesWithTagger, false);
    assert.equal(assessQcFormationRecount(right, left).validatedAgreement, false);

    const mediumCorrection = decideFormationVerification({
      verifierGeometry: { ...right, confidence: 'MEDIUM' },
      taggerGeometry: left,
      modelStatus: 'VERIFIED'
    });
    assert.equal(mediumCorrection.status, 'CONTESTED');
  });

  it('requires an exact, usable-confidence recount before QC agreement', () => {
    const exact = decideFormationVerification({
      verifierGeometry: geometry(),
      taggerGeometry: geometry(),
      modelStatus: 'UNVERIFIED'
    });
    assert.equal(exact.status, 'VERIFIED');
    assert.equal(exact.agreesWithTagger, true);
    assert.equal(assessQcFormationRecount(geometry(), geometry()).validatedAgreement, true);
    assert.equal(assessQcFormationRecount(
      geometry({ confidence: 'LOW' }),
      geometry()
    ).validatedAgreement, false);
    assert.equal(assessQcFormationRecount(geometry(), null).validatedAgreement, false);
  });

  it('preserves a valid Trips family but never claims agreement when side is unresolved', () => {
    const unknownSide = geometry({ tripsSide: 'UNKNOWN' });
    assert.equal(compareFormationGeometries(unknownSide, geometry()).status, 'INDETERMINATE');
    const verifier = decideFormationVerification({
      verifierGeometry: unknownSide,
      taggerGeometry: geometry(),
      modelStatus: 'UNVERIFIED'
    });
    assert.equal(verifier.status, 'VERIFIED');
    assert.equal(verifier.canonicalFamily, 'TRIPS');
    assert.equal(verifier.agreesWithTagger, false);
    assert.equal(assessQcFormationRecount(unknownSide, geometry()).validatedAgreement, false);
  });

  it('marks incomplete or over-counted raw agent geometry unusable for coach benchmarks', () => {
    const missingBackfield = inspectFormationGeometry({
      ...geometry(),
      backfieldEligibleCount: null
    });
    const overCounted = inspectFormationGeometry({
      ...geometry(),
      backfieldEligibleCount: 2
    });

    assert.equal(missingBackfield.kind, 'INDETERMINATE');
    assert.equal(overCounted.kind, 'INTERNAL_CONFLICT');
  });

  it('teaches every visual agent that personnel roles never replace the alignment census', () => {
    for (const prompt of [
      FILM_TAGGER_SYSTEM_PROMPT,
      FORMATION_VERIFIER_SYSTEM_PROMPT,
      TACTICAL_ANALYST_SYSTEM_PROMPT,
      QC_VALIDATOR_SYSTEM_PROMPT
    ]) {
      assert.match(prompt, /first personnel digit is NOT the number of backs remaining in the backfield/i);
      assert.match(prompt, /attached eligible TE/i);
      assert.match(prompt, /flexed RB/i);
      assert.match(prompt, /eligibleLeft \+ eligibleRight \+ backfieldEligibleCount must equal 5/i);
      assert.match(prompt, /3X0/i);
    }
  });
});
