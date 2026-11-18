import test from 'node:test';
import assert from 'node:assert/strict';
import { decideFormationVerification } from '../server/football/formationRules';
import { SemanticValidator } from '../server/ai/semanticValidator';
import type { FormationGeometry, SnapMaster } from '../server/types/football';

const geometry = (patch: Partial<FormationGeometry> = {}): FormationGeometry => ({
  classificationMoment: 'AT_SNAP', atSnapDistribution: '2X2', eligibleLeft: 2, eligibleRight: 2, backfieldEligibleCount: 1,
  attachedEligibleLeft: 0, attachedEligibleRight: 0, detachedEligibleLeft: 2, detachedEligibleRight: 2, emptyBackfield: false,
  tripsSide: 'NONE', bunchSide: 'NONE', stackSide: 'NONE', nubSide: 'NONE', presentation: 'NORMAL',
  evidenceFrameIndices: [4], confidence: 'HIGH', notes: [], ...patch
});

test('two readers that agree on distribution, backfield and trips side but split one receiver differently do not contest the formation', () => {
  // the Verifier called one right-side receiver attached to the line; the Tagger called all four detached
  const verifier = geometry({ attachedEligibleRight: 1, detachedEligibleRight: 1 });
  const d = decideFormationVerification({ verifierGeometry: verifier, taggerGeometry: geometry(), modelStatus: 'VERIFIED' });
  assert.equal(d.status, 'VERIFIED');
  assert.equal(d.agreesWithTagger, true);
  assert.ok(d.issues.some((i) => i.startsWith('MINOR_ATTACHMENT_SPLIT_DIFFERENCE')));
});

test('a difference in the distribution, the backfield or the trips side is still contested', () => {
  for (const patch of [
    { atSnapDistribution: '1X3' as const, eligibleLeft: 1, eligibleRight: 3, attachedEligibleLeft: 0, detachedEligibleLeft: 1, attachedEligibleRight: 0, detachedEligibleRight: 3, tripsSide: 'RIGHT' as const },
    { backfieldEligibleCount: 2, eligibleLeft: 2, eligibleRight: 1, atSnapDistribution: '2X1' as const, attachedEligibleRight: 0, detachedEligibleRight: 1 }
  ]) {
    const d = decideFormationVerification({ verifierGeometry: geometry(patch), taggerGeometry: geometry(), modelStatus: 'VERIFIED' });
    assert.equal(d.status, 'CONTESTED', JSON.stringify(patch));
    assert.equal(d.agreesWithTagger, false);
  }
});

const contestedSnap = (issues: string[]): Partial<SnapMaster> => ({
  formationFamily: 'DOUBLES / 2x2',
  formation: 'DOUBLES / 2x2',
  formationGeometry: geometry(),
  formationVerification: {
    status: 'CONTESTED', agreesWithFilmTagger: false, correctedFormationFamily: 'UNKNOWN', correctedFormation: 'UNKNOWN',
    geometry: geometry(), issues, explanation: 'x', modelName: 'm', promptVersion: 'p', schemaVersion: '7.4.0',
    evidenceVersion: 1, analysisRunId: 'RUN-1', verifiedAt: new Date().toISOString()
  }
});

test('when the two AI readings disagree the Film Tagger label is kept (low confidence), so the field is not drawn from a guess', () => {
  const res = SemanticValidator.validateSnapClassifications(contestedSnap(['FORMATION_AI_DISAGREEMENT: Film Tagger read "A"; independent verifier counted "B". Coach decision required.']));
  // with a usable census the family comes from the numeric geometry (2x2 is DOUBLES), never UNKNOWN
  assert.equal(res.normalizedUpdates.formationFamily, 'DOUBLES / 2x2');
  assert.notEqual(res.normalizedUpdates.formation, 'UNKNOWN');
  assert.ok(res.warnings.some((w) => w.startsWith('FORMATION_AI_DISAGREEMENT')));
});

test('any other unresolved verification still erases the formation', () => {
  const res = SemanticValidator.validateSnapClassifications(contestedSnap(['Receiver alignment obstructed by referee']));
  assert.ok(res.warnings.some((w) => w.includes('FORMATION_VERIFICATION_UNRESOLVED')));
  assert.equal(res.normalizedUpdates.formationFamily, 'UNKNOWN');
  assert.equal(res.normalizedUpdates.formation, 'UNKNOWN');
});
