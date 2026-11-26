import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const prompt = readFileSync(new URL('../server/prompts/filmTagger.ts', import.meta.url), 'utf8');

test('the Tagger prompt keeps player coordinates and defensive sides in screen space', () => {
  assert.match(prompt, /SCREEN TERMS ONLY/);
  assert.match(prompt, /never convert to the offense's own left\/right/);
  assert.match(prompt, /Use the same screen terms for DL sides and LB positions/);
  assert.match(prompt, /estimated ground-contact point/);
});
