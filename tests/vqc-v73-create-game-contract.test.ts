import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CreateGameCoachInputSchema } from '../server/schemas/mutationDtoSchemas';
import { buildCreateGamePayload } from '../src/utils/gameCreationPayload';

const form = () => ({
  opponent: 'Georgia Tech',
  season: '2026',
  date: '2026-10-12',
  location: 'Away' as const,
  targetUnit: 'DEFENSE' as const,
  notes: ''
});

describe('VQC 7.3 — Create Game API DTO regression', () => {
  it('sends only coach-controlled fields and validates under the strict backend schema', () => {
    const dto = buildCreateGamePayload(form());
    assert.equal(CreateGameCoachInputSchema.safeParse(dto).success, true);
    assert.equal(dto.opponent, 'Georgia Tech');
    assert.equal(dto.targetUnit, 'DEFENSE');
    assert.deepEqual(Object.keys(dto).sort(), [
      'date', 'location', 'notes', 'opponent', 'season', 'targetTeam', 'targetUnit'
    ].sort());
  });
  it('does not forward injected server-owned counters even from a contaminated form object', () => {
    // Runtime objects can contain extra properties even though TypeScript rejects them.
    const contaminatedForm = Object.assign(form(), {
      totalClips: 8, totalSnaps: 20, validatedSnaps: 13,
      pendingQCSnaps: 4, qcStatus: 'VALIDATED'
    });
    const dto = buildCreateGamePayload(contaminatedForm);
    for (const key of ['totalClips','totalSnaps','validatedSnaps','pendingQCSnaps','qcStatus']) {
      assert.equal(Object.hasOwn(dto,key),false,key);
    }
    assert.equal(CreateGameCoachInputSchema.safeParse(dto).success,true);
  });
  it('keeps server-owned counters forbidden at the API boundary', () => {
    const result=CreateGameCoachInputSchema.safeParse({
      ...buildCreateGamePayload(form()),
      totalClips: 0,totalSnaps: 0,validatedSnaps: 0,pendingQCSnaps: 0
    });
    assert.equal(result.success,false);
    if(!result.success){
      assert.equal(result.error.issues[0].code,'unrecognized_keys');
      const keys=(result.error.issues[0] as any).keys;
      for(const name of ['totalClips','totalSnaps','validatedSnaps','pendingQCSnaps']){
        assert.ok(keys.includes(name));
      }
    }
  });
  it('normalizes whitespace in opponent name while retaining target team identity', () => {
    const result=buildCreateGamePayload({...form(),opponent:'  Georgia Tech  '});
    assert.equal(result.opponent,'Georgia Tech');
    assert.equal(result.targetTeam,'Georgia Tech');
  });
  it('creates a game before the user starts a manually tagged video upload', () => {
    const games=readFileSync(new URL('../src/pages/Games.tsx',import.meta.url),'utf8');
    const client=readFileSync(new URL('../src/api/client.ts',import.meta.url),'utf8');
    assert.match(games,/api.createGame\(buildCreateGamePayload\(/);
    assert.match(client,/createGame: \(data: import\('\.\.\/\.\.\/server\/schemas\/mutationDtoSchemas'\)\.CreateGameCoachInput\)/);
    assert.match(games,/Optionally select a camera angle and jersey colors/);
  });
});
