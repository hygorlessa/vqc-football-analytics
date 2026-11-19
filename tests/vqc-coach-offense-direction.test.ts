import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coachFacingFromContext, filmIngestHint, FilmIngestContextSchema, withOffenseDirection } from '../server/analytics/filmIngestContext';
import { resolveFacing, acrossToOffenseSide, normalizeOffenseCensus } from '../server/football/playerCensus';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the coach direction becomes a fact in the prompt hint, on the right axis', () => {
  const base = { cameraAngle: 'DRONE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'BLACK', source: 'COACH_PREUPLOAD' } as const;
  const up = filmIngestHint(withOffenseDirection(base, 'UP'));
  assert.match(up, /COACH-DECLARED OFFENSE DIRECTION[^\n]*TOP of the screen[^\n]*DEFENSE stands ABOVE[^\n]*SCREEN_LEFT \/ SCREEN_RIGHT[^\n]*defenseOnScreen ABOVE/);
  assert.match(filmIngestHint(withOffenseDirection(base, 'DOWN')), /BOTTOM of the screen[^\n]*defenseOnScreen BELOW/);
  assert.match(filmIngestHint(withOffenseDirection(base, 'LEFT')), /LEFT of the screen[^\n]*SCREEN_TOP \/ SCREEN_BOTTOM[^\n]*defenseOnScreen LEFT/);
  assert.match(filmIngestHint(withOffenseDirection(base, 'RIGHT')), /RIGHT of the screen[^\n]*defenseOnScreen RIGHT/);
  assert.doesNotMatch(filmIngestHint(base), /OFFENSE DIRECTION/, 'no direction, no line');
});

test('a snap with no context gets an empty one, UNKNOWN clears the direction, and the schema stays strict', () => {
  const fresh = withOffenseDirection(undefined, 'UP');
  assert.deepEqual([fresh.cameraAngle, fresh.offenseJerseyColor, fresh.defenseJerseyColor, fresh.offenseDirection, fresh.source], ['UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UP', 'COACH_EDIT']);
  assert.equal(coachFacingFromContext(fresh), 'UP');
  const cleared = withOffenseDirection(fresh, 'UNKNOWN');
  assert.equal(cleared.offenseDirection, undefined);
  assert.equal(coachFacingFromContext(cleared), undefined);
  assert.equal(FilmIngestContextSchema.safeParse({ ...fresh, extra: 1 }).success, false);
  assert.equal(FilmIngestContextSchema.safeParse({ ...fresh, offenseDirection: 'SIDEWAYS' }).success, false);
});

test('the coach direction decides the facing; positions on the wrong axis are flagged, never silently converted', () => {
  // the Clip 002 misread: the model listed the line as running up-down (TOP/BOTTOM) although the yard lines run left-right
  const wrongAxis = normalizeOffenseCensus({
    defenseOnScreen: 'LEFT', orientationEvidence: 'x',
    players: [
      ...['SCREEN_BOTTOM', 'SCREEN_BOTTOM', 'CENTER', 'SCREEN_TOP', 'SCREEN_TOP'].map((across) => ({ role: 'OL', across, placement: 'ATTACHED', frameIndex: 8 })),
      { role: 'QB', across: 'CENTER', placement: 'BACKFIELD', frameIndex: 8 }
    ]
  }, 24);
  assert.ok(wrongAxis);
  const r = resolveFacing(wrongAxis!, 'UP');
  assert.deepEqual([r.facing, r.source, r.conflict], ['UP', 'COACH', true], 'the coach says UP, the listed positions are on the other axis: a conflict, not a guess');
  assert.equal(acrossToOffenseSide('SCREEN_LEFT', 'UP'), 'LEFT');
  assert.equal(acrossToOffenseSide('SCREEN_LEFT', 'DOWN'), 'RIGHT');
});

test('the direction can be set from the Film Room: a route with no spend, a client call and a selector', () => {
  const api = read('server/routes/api.ts');
  assert.match(api, /router\.post\('\/snaps\/:id\/offense-direction'/);
  assert.match(api, /OffenseDirectionSchema\.safeParse\(req\.body\?\.direction\)/);
  assert.match(api, /withOffenseDirection\(snap\.filmIngestContext, parsed\.data\)/);
  const route = api.slice(api.indexOf("'/snaps/:id/offense-direction'"), api.indexOf("'/snaps/:id/extract-frames'"));
  assert.doesNotMatch(route, /meteredVertexCall|GeminiAIService|runFilmTagger/, 'setting the direction never calls the AI');
  assert.match(read('src/api/client.ts'), /setOffenseDirection: \(snapId: string, direction:/);
  const room = read('src/pages/FilmRoom.tsx');
  assert.match(room, /value=\{selectedSnap\.filmIngestContext\?\.offenseDirection \?\? 'UNKNOWN'\}/);
  assert.match(room, /api\.setOffenseDirection\(selectedSnap\.snapId, direction\)/);
});

test('the Tagger and the verifier are told to read the yard lines first', () => {
  const ai = read('server/ai/geminiClient.ts');
  assert.equal((ai.match(/lies ALONG a yard line/g) || []).length, 2, 'both prompts carry the rule');
  assert.match(ai, /coachFacingFromContext\(snap\.filmIngestContext\)/);
});
