import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ENGINE_CONFIG, LEGACY_FAST_AND_VIDEO_MODELS, VQC_FAST_MODEL, VQC_VIDEO_MODEL } from '../server/db/engineConfig';
import { VQC_FLAGSHIP_MODEL } from '../server/config/flagshipModelPricing';

test('the three model fields default to the one model the operator chose for everything', () => {
  assert.equal(VQC_FLAGSHIP_MODEL, 'claude-sonnet-5');
  assert.equal(VQC_FAST_MODEL, 'claude-sonnet-5');
  assert.equal(VQC_VIDEO_MODEL, 'claude-sonnet-5');
  assert.equal(DEFAULT_ENGINE_CONFIG.geminiFastModel, process.env.GEMINI_FAST_MODEL || 'claude-sonnet-5');
  assert.equal(DEFAULT_ENGINE_CONFIG.geminiVideoModel, process.env.GEMINI_VIDEO_MODEL || 'claude-sonnet-5');
  assert.equal(DEFAULT_ENGINE_CONFIG.geminiDeepModel, process.env.GEMINI_DEEP_MODEL || 'claude-sonnet-5');
});

test('only earlier defaults are migrated, never a model the coach typed', () => {
  assert.deepEqual(LEGACY_FAST_AND_VIDEO_MODELS, ['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen']);
  assert.ok(!LEGACY_FAST_AND_VIDEO_MODELS.includes('claude-sonnet-5'));
});

test('the paid model is chosen from a short allowlist at deploy time and defaults to Claude', async () => {
  const { resolvePaidModel, VQC_PAID_MODEL_CHOICES } = await import('../server/config/flagshipModelPricing');
  assert.deepEqual([...VQC_PAID_MODEL_CHOICES], ['claude-sonnet-5', 'gemini-4-hydrogen', 'gemini-3.8-flash']);
  assert.equal(resolvePaidModel('gemini-3.8-flash'), 'gemini-3.8-flash');
  assert.equal(resolvePaidModel('gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(resolvePaidModel('claude-sonnet-5'), 'claude-sonnet-5');
  for (const odd of [undefined, '', 'gemini-3.1-pro-preview', 'claude-opus-5-5', 'x; rm -rf']) assert.equal(resolvePaidModel(odd), 'claude-sonnet-5', String(odd));
});
