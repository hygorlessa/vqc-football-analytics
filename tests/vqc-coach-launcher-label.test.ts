import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the Pigskin button announces the same text it shows, and keeps the reason it is disabled as its tooltip', () => {
  const src = fs.readFileSync('src/components/copilot/CoachCopilotLauncher.tsx', 'utf8');
  assert.match(src, /const label = compact \? tr\('Ask Pigskin about this'\) : tr\('Ask Coach Pigskin'\);/);
  assert.match(src, /aria-label=\{label\}/);
  assert.match(src, /title=\{ready \? label : tr\('Choose an opponent first'\)\}/);
  assert.match(src, /\{label\}\s+<\/Button>/);
  assert.doesNotMatch(src, /title=\{ready \? tr\('Ask Coach Pigskin'\)/);
});
