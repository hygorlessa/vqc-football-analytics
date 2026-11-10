import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MIN_SEARCH_MS, SEARCH_STEP_MS, TALKING_MS, remainingSearchDelay } from '../src/components/copilot/searchTiming';

test('a quick answer still leaves Pigskin at work for the minimum time; a slow one adds nothing', () => {
  assert.equal(remainingSearchDelay(1000, 1000), MIN_SEARCH_MS);
  assert.equal(remainingSearchDelay(1000, 1000 + 400), MIN_SEARCH_MS - 400);
  assert.equal(remainingSearchDelay(1000, 1000 + MIN_SEARCH_MS), 0);
  assert.equal(remainingSearchDelay(1000, 1000 + MIN_SEARCH_MS + 5000), 0);
  assert.equal(remainingSearchDelay(5000, 1000), MIN_SEARCH_MS, 'a clock that went backwards never waits longer than the minimum');
  assert.ok(MIN_SEARCH_MS >= 3000 && TALKING_MS >= 5000);
  assert.ok(SEARCH_STEP_MS * 3 <= MIN_SEARCH_MS + 100, 'all three status lines get shown during the minimum time');
});

test('the drawer waits only after a successful answer, shows him bigger, and keeps talking longer', () => {
  const src = fs.readFileSync('src/components/copilot/CoachCopilotDrawer.tsx', 'utf8');
  assert.match(src, /const searchStartedAt = Date\.now\(\);/);
  const ok = src.slice(src.indexOf('const searchStartedAt'), src.indexOf('} catch (err: any) {'));
  assert.match(ok, /remainingSearchDelay\(searchStartedAt, Date\.now\(\)\)/);
  const failure = src.slice(src.indexOf('} catch (err: any) {', src.indexOf('const searchStartedAt')), src.indexOf('} finally {', src.indexOf('const searchStartedAt')));
  assert.doesNotMatch(failure, /remainingSearchDelay/);
  assert.match(src, /mood="writing" size="lg"/);
  assert.match(src, /\}, TALKING_MS\);/);
  assert.match(src, /SEARCH_STEP_MS\);/);
});
