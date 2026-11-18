import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const prompt = readFileSync(new URL('../server/prompts/filmTagger.ts', import.meta.url), 'utf8');

test('the Tagger prompt anchors each lineman to the center and warns against mirroring the 3 and the 2i', () => {
  assert.match(prompt, /find the center first/);
  assert.match(prompt, /to the left of the center on screen is SCREEN_LEFT/);
  assert.match(prompt, /do not mirror them/);
});
