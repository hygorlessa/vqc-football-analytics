import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isTacticalVideoEnabled } from '../server/ai/geminiClient';
import { DEFAULT_ENGINE_CONFIG } from '../server/db/engineConfig';
import { VQC_FLAGSHIP_MODEL } from '../server/config/flagshipModelPricing';

const CLIENT = readFileSync(new URL('../server/ai/geminiClient.ts', import.meta.url), 'utf8');
const ENV_EXAMPLE = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');

test('paid Vertex defaults: tactical video is opt-in and the deep model matches the gates', async (t) => {
  await t.test('continuous tactical video is off unless the flag is exactly "true"', () => {
    assert.equal(isTacticalVideoEnabled({} as NodeJS.ProcessEnv), false);
    for (const value of ['', 'false', 'FALSE', 'TRUE', 'True', ' true', 'true ', '1', 'yes', 'on', 'enabled']) {
      assert.equal(isTacticalVideoEnabled({ VQC_ENABLE_DYNAMIC_TACTICAL: value } as NodeJS.ProcessEnv), false, JSON.stringify(value));
    }
    assert.equal(isTacticalVideoEnabled({ VQC_ENABLE_DYNAMIC_TACTICAL: 'true' } as NodeJS.ProcessEnv), true);
  });

  await t.test('the Tactical Analyst attaches video only through that opt-in', () => {
    assert.match(CLIENT, /const includeTacticalVideo = hasTacticalVideo && isTacticalVideoEnabled\(\);/);
    assert.doesNotMatch(CLIENT, /VQC_ENABLE_DYNAMIC_TACTICAL !== 'false'/);
    assert.match(ENV_EXAMPLE, /# VQC_ENABLE_DYNAMIC_TACTICAL="true"/, 'documented, commented out');
  });

  await t.test('the default deep model is the one the paid Vertex gates accept', () => {
    assert.equal(VQC_FLAGSHIP_MODEL, 'gemini-3.1-pro-preview');
    if (!process.env.GEMINI_DEEP_MODEL) assert.equal(DEFAULT_ENGINE_CONFIG.geminiDeepModel, VQC_FLAGSHIP_MODEL);
    assert.match(ENV_EXAMPLE, /GEMINI_DEEP_MODEL="gemini-3\.1-pro-preview"/);
  });
});
