import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FILM_TAGGER_SYSTEM_PROMPT} from '../server/prompts/filmTagger';

test('sack instructions allow unknown yards when the loss cannot be measured',()=>{
  assert.doesNotMatch(FILM_TAGGER_SYSTEM_PROMPT,/yardsGained MUST be a NEGATIVE integer/i);
  assert.match(FILM_TAGGER_SYSTEM_PROMPT,/yardsGained[^\n]*null/i);
  const client=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  assert.doesNotMatch(client,/yardsGained: MUST BE A NEGATIVE INTEGER/i);
  assert.match(client,/yardsGained:[^\n]*null/i);
});
