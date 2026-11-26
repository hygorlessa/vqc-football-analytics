import test from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel } from '@google/genai';
import { buildVertexExecutionProfileP7G1013 } from '../server/ai/vertexExecutionProfileP7G1013';
import { VQC_MODEL_PRICING_BRLS } from '../server/config/flagshipModelPricing';

test('the Hydrogen reserve gets the same output caps and LOW thinking, so switching changes the model and not the budget shape', () => {
  for (const agent of ['FORMATION_VERIFIER', 'FILM_TAGGER', 'TACTICAL_ANALYST', 'QC_VALIDATOR'] as const) {
    assert.deepEqual(buildVertexExecutionProfileP7G1013('gemini-3.8-flash', agent), buildVertexExecutionProfileP7G1013('gemini-4-hydrogen', agent), agent);
  }
  assert.equal(buildVertexExecutionProfileP7G1013('gemini-3.8-flash', 'FILM_TAGGER').thinkingConfig?.thinkingLevel, ThinkingLevel.LOW);
  assert.equal(buildVertexExecutionProfileP7G1013('gemini-3.8-flash', 'FILM_TAGGER').maxOutputTokens, 32768);
});

test('the reserve is priced so a recorded call shows a cost', () => {
  const row = VQC_MODEL_PRICING_BRLS.find((m) => m.modelName === 'gemini-3.8-flash');
  assert.ok(row && row.inputBrlPerMillion > 0 && row.outputBrlPerMillion > row.inputBrlPerMillion);
});
