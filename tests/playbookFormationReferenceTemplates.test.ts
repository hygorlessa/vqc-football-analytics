import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessAuthoredFormationCompatibility } from '../server/playbooks/formationCompatibility';
import { getFormationReferenceTemplates } from '../src/components/playbook/formationReferenceTemplates';

describe('VQC formation reference templates', () => {
  it('provides named, placed eleven-player references for each side without marking them reviewed', () => {
    for (const unit of ['OFFENSE', 'DEFENSE'] as const) {
      const templates = getFormationReferenceTemplates(unit);
      assert.ok(templates.length > 0);
      for (const template of templates) {
        assert.equal(template.unit, unit);
        assert.equal(template.side.players.length, 11, template.name);
        assert.ok(template.side.players.every((player) => player.label && player.position &&
          player.x !== null && player.y !== null && player.x >= 0 && player.x <= 1 && player.y >= 0 && player.y <= 1), template.name);
        assert.equal(template.side.classificationEvidence.source, 'VQC_REFERENCE');
        assert.equal(template.side.classificationEvidence.status, 'REVIEW_REQUIRED');
      }
    }
  });

  it('keeps VQC Doubles and Trips layouts consistent with their receiver distributions', () => {
    const offense = getFormationReferenceTemplates('OFFENSE');
    const doubles = offense.find((template) => template.name === '2 Spread / Doubles 2×2')!;
    const trips = offense.find((template) => template.name === 'Trips Right')!;
    const assess = (template: typeof doubles) => assessAuthoredFormationCompatibility({
      unit: 'OFFENSE', formationName: template.side.formationName,
      receiverDistribution: template.side.receiverDistribution, side: template.side
    });
    assert.equal(assess(doubles).derivedDistribution, '2X2');
    assert.equal(assess(doubles).status, 'MATCH');
    assert.equal(assess(trips).derivedDistribution, '1X3');
    assert.equal(assess(trips).status, 'MATCH');
  });

  it('places offensive reference formations below the line and defensive formations above it', () => {
    for (const template of getFormationReferenceTemplates('OFFENSE')) {
      assert.ok(template.side.players.every((player) => player.y !== null && player.y >= 0.5), template.name);
    }
    for (const template of getFormationReferenceTemplates('DEFENSE')) {
      assert.ok(template.side.players.every((player) => player.y !== null && player.y < 0.5), template.name);
    }
  });
});
