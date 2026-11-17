import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ENGINE_CONFIG, LEGACY_FAST_AND_VIDEO_MODEL, VQC_FAST_MODEL, VQC_VIDEO_MODEL } from '../server/db/engineConfig';
import { VQC_FLAGSHIP_MODEL } from '../server/config/flagshipModelPricing';

test('the three model fields default to the models the operator chose', () => {
  assert.equal(DEFAULT_ENGINE_CONFIG.geminiFastModel, process.env.GEMINI_FAST_MODEL || 'gemini-3.8-flash');
  assert.equal(DEFAULT_ENGINE_CONFIG.geminiVideoModel, process.env.GEMINI_VIDEO_MODEL || 'gemini-4-hydrogen');
  assert.equal(VQC_FAST_MODEL, 'gemini-3.8-flash');
  assert.equal(VQC_VIDEO_MODEL, 'gemini-4-hydrogen');
  assert.equal(VQC_FLAGSHIP_MODEL, 'gemini-4-carbon');
  assert.equal(LEGACY_FAST_AND_VIDEO_MODEL, 'gemini-2.5-flash', 'only this old default is migrated, never a model the coach typed');
});

test('only the deep model feeds the paid gates; the fast and video fields are not paid-agent models', () => {
  // the spend gates accept the flagship alone, so setting another model in these fields cannot reach a paid call
  assert.notEqual(VQC_FAST_MODEL, VQC_FLAGSHIP_MODEL);
  assert.notEqual(VQC_VIDEO_MODEL, VQC_FLAGSHIP_MODEL);
});
