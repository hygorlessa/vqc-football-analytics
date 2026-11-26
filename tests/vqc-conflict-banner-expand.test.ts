import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/field/TacticalField2D.tsx', import.meta.url), 'utf8');

test('the conflict banner reading is a button that expands the whole sentence, and is not hidden on small screens', () => {
  const start = src.indexOf('Banner de Análise de Conflito Tático');
  const region = src.slice(start, start + 2600);
  assert.match(region, /<button[\s\S]*aria-expanded=\{conflictReadOpen\}/);
  assert.match(region, /setConflictReadOpen\(\(open\) => !open\)/);
  assert.match(region, /title=\{conflictAnalysis\.coachingRead\}/);
  assert.match(region, /conflictReadOpen \? 'whitespace-normal' : 'truncate'/);
  assert.doesNotMatch(region, /hidden md:block/);
});
