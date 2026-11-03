import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SemanticValidator } from '../server/ai/semanticValidator';
import { validateTacticalLabelContract } from '../server/analytics/tacticalLabelContract';

describe('Tactical label contract and source-aware semantic validation', () => {
  it('keeps an independent Tactical RUN when Film Tagger says PASS', () => {
    const result = SemanticValidator.validateSnapClassifications({
      playType: 'PASS',
      tacticalPlayType: 'RUN',
      runFamily: 'COUNTER',
      passConcept: 'UNKNOWN'
    });

    assert.equal(result.normalizedUpdates.runFamily, undefined);
    assert.ok(result.warnings.some((warning) => warning.includes('PLAY_TYPE_AGENT_DISAGREEMENT')));
  });

  it('uses Tactical PASS to clear a run family even when Film Tagger says RUN', () => {
    const result = SemanticValidator.validateSnapClassifications({
      playType: 'RUN',
      tacticalPlayType: 'PASS',
      runFamily: 'COUNTER',
      passConcept: 'MESH'
    });

    assert.equal(result.normalizedUpdates.runFamily, 'UNKNOWN');
    assert.ok(result.warnings.some((warning) => warning.includes('PLAY_TYPE_AGENT_DISAGREEMENT')));
  });

  it('allows both concepts for RPO when both branches are visible', () => {
    const result = SemanticValidator.validateSnapClassifications({
      playType: 'PASS',
      tacticalPlayType: 'RPO',
      runFamily: 'INSIDE ZONE',
      passConcept: 'MESH'
    });

    assert.equal(result.normalizedUpdates.runFamily, undefined);
    assert.equal(result.normalizedUpdates.passConcept, undefined);
  });

  it('treats SCREEN as pass-like while retaining its pass concept', () => {
    const result = SemanticValidator.validateSnapClassifications({
      playType: 'RUN',
      tacticalPlayType: 'SCREEN',
      runFamily: 'COUNTER',
      passConcept: 'MESH'
    });

    assert.equal(result.normalizedUpdates.runFamily, 'UNKNOWN');
    assert.equal(result.normalizedUpdates.passConcept, undefined);
  });

  it('clears specific concepts when the Tactical play type is explicitly UNKNOWN', () => {
    const result = SemanticValidator.validateSnapClassifications({
      playType: 'PASS',
      tacticalPlayType: 'UNKNOWN',
      runFamily: 'COUNTER',
      passConcept: 'MESH'
    }, {
      tacticalPlayType: {
        value: 'UNKNOWN',
        confidence: 'UNKNOWN',
        sourceObservationIds: [],
        provenance: 'TACTICAL_ANALYST',
        updatedAt: '2026-11-01T00:00:00.000Z'
      }
    });

    assert.equal(result.normalizedUpdates.runFamily, 'UNKNOWN');
    assert.equal(result.normalizedUpdates.passConcept, 'UNKNOWN');
  });

  it('preserves legacy Film Tagger gating when older callers omit Tactical play type', () => {
    const result = SemanticValidator.validateSnapClassifications({
      playType: 'RUN',
      runFamily: 'COUNTER',
      passConcept: 'DAGGER'
    });

    assert.equal(result.normalizedUpdates.passConcept, 'UNKNOWN');
  });

  it('flags contradictory coach labels without changing or inferring the submitted values', () => {
    const issues = validateTacticalLabelContract({
      playType: 'SCREEN',
      runConcept: 'OTHER',
      passConcept: 'UNKNOWN'
    });

    assert.deepEqual(issues.map((issue) => issue.code), ['PASS_WITH_RUN_CONCEPT']);
  });

  it('accepts RPO with two known branches and leaves legacy labels without playType undecided', () => {
    assert.deepEqual(validateTacticalLabelContract({
      playType: 'RPO',
      runConcept: 'INSIDE ZONE',
      passConcept: 'MESH'
    }), []);
    assert.deepEqual(validateTacticalLabelContract({ runConcept: 'OTHER' }), []);
  });
});
