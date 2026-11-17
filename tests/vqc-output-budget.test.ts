import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildVertexExecutionProfileP7G1013 } from '../server/ai/vertexExecutionProfileP7G1013';

const cap = (agent: Parameters<typeof buildVertexExecutionProfileP7G1013>[1]) => buildVertexExecutionProfileP7G1013('gemini-3.1-pro-preview', agent).maxOutputTokens;

test('agents that answer with a long JSON and think at HIGH level have headroom beyond the thinking budget', () => {
  // a QC Validator answer was cut mid-string at 4096 (thinking and answer share one budget)
  assert.ok(cap('QC_VALIDATOR') >= 8192);
  assert.ok(cap('FORMATION_VERIFIER') >= 8192);
  assert.ok(cap('FILM_TAGGER') >= 16384, 'the Film Tagger also returns the per-player census and the defensive alignment');
  for (const agent of ['QC_VALIDATOR', 'FORMATION_VERIFIER', 'FILM_TAGGER', 'TACTICAL_ANALYST'] as const) assert.ok(cap(agent) <= 65536, agent);
});

test('a cut-off or empty answer is reported as a token-limit stop at every parse site', () => {
  const src = readFileSync(new URL('../server/ai/geminiClient.ts', import.meta.url), 'utf8');
  // four agents x (invalid JSON, empty response); an empty answer is what a Gemini 4 call returned when thinking ate the budget
  assert.equal((src.match(/truncationNote\(response\)/g) || []).length, 8);
  assert.match(src, /finishReason === 'MAX_TOKENS'/);
});
