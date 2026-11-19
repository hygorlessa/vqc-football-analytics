import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ENGINE_CONFIG, LEGACY_FAST_AND_VIDEO_MODELS, VQC_FAST_MODEL, VQC_VIDEO_MODEL } from '../server/db/engineConfig';
import { VQC_FLAGSHIP_MODEL } from '../server/config/flagshipModelPricing';

test('the deep and video agents run on Gemini 4 Hydrogen and the fast model is Gemini 3.8 Flash', () => {
  assert.equal(VQC_FLAGSHIP_MODEL, 'gemini-4-hydrogen');
  assert.equal(VQC_FAST_MODEL, 'gemini-3.8-flash');
  assert.equal(VQC_VIDEO_MODEL, 'gemini-4-hydrogen');
  assert.equal(DEFAULT_ENGINE_CONFIG.geminiFastModel, process.env.GEMINI_FAST_MODEL || 'gemini-3.8-flash');
  assert.equal(DEFAULT_ENGINE_CONFIG.geminiVideoModel, process.env.GEMINI_VIDEO_MODEL || 'gemini-4-hydrogen');
  assert.equal(DEFAULT_ENGINE_CONFIG.geminiDeepModel, process.env.GEMINI_DEEP_MODEL || 'gemini-4-hydrogen');
});

test('only earlier defaults are migrated (the removed Claude one included), never a model the coach typed', () => {
  assert.deepEqual(LEGACY_FAST_AND_VIDEO_MODELS, ['gemini-2.5-flash', 'claude-sonnet-5']);
  assert.ok(!LEGACY_FAST_AND_VIDEO_MODELS.includes('gemini-3.8-flash') && !LEGACY_FAST_AND_VIDEO_MODELS.includes('gemini-4-hydrogen'));
});

test('the paid model is chosen from a short allowlist at deploy time: Hydrogen, with Gemini 3.8 Flash as the reserve, and Claude is gone', async () => {
  const { resolvePaidModel, VQC_PAID_MODEL_CHOICES, gateCeilingsFor } = await import('../server/config/flagshipModelPricing');
  assert.deepEqual([...VQC_PAID_MODEL_CHOICES], ['gemini-4-hydrogen', 'gemini-3.8-flash']);
  assert.equal(resolvePaidModel('gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(resolvePaidModel('gemini-3.8-flash'), 'gemini-3.8-flash');
  for (const odd of [undefined, '', 'claude-sonnet-5', 'gemini-3.1-pro-preview', 'claude-opus-5-5', 'x; rm -rf']) assert.equal(resolvePaidModel(odd), 'gemini-4-hydrogen', String(odd));
  assert.deepEqual(gateCeilingsFor('gemini-4-hydrogen'), { input: 1_048_576, output: 65_536 });
});
