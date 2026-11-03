import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToString } from 'react-dom/server';
import type { PlayerProfile } from '../server/types/football';
import { findProfileForCoachJersey } from '../src/components/field/tacticalRosters';
import { TacticalField2D } from '../src/components/field/TacticalField2D';
import { LocaleProvider } from '../src/i18n/LocaleContext';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const ROSTER = read('../src/components/field/tacticalRosters.ts');
const FIELD = read('../src/components/field/TacticalField2D.tsx');
const FILM_ROOM = read('../src/pages/FilmRoom.tsx');
const REMOVED_NAMES = ['J. Carter', 'T. Powell', 'M. Robinson', 'C. Wallace', 'K. Efford', 'W. Howard', 'Q. Judkins', 'J. Klare'];

const profile = (team: string, jerseyNo: number, playerName: string): PlayerProfile =>
  ({ playerKey: `${team}_${jerseyNo}`, team, jerseyNo, playerName, positionGroup: 'CB', role: 'Corner', side: 'BOUNDARY' }) as unknown as PlayerProfile;

test('the tactical field invents no athlete and no team', async (t) => {
  await t.test('a real profile is attached only for the right team and a unique jersey', () => {
    const roster = [profile('Acme U', 24, 'Real Corner'), profile('Acme U', 17, 'Twin A'), profile('Acme U', 17, 'Twin B'), profile('Other U', 55, 'Elsewhere')];
    assert.equal(findProfileForCoachJersey(roster, 'Acme U', 24)?.playerName, 'Real Corner');
    assert.equal(findProfileForCoachJersey(roster, '  acme u ', 24)?.playerName, 'Real Corner', 'team match ignores case and spaces');
    assert.equal(findProfileForCoachJersey(roster, 'Acme U', 17), undefined, 'two athletes with one number is ambiguous');
    assert.equal(findProfileForCoachJersey(roster, 'Acme U', 55), undefined, 'a number from another team never matches');
    assert.equal(findProfileForCoachJersey(roster, undefined, 24), undefined, 'no team, no match');
    assert.equal(findProfileForCoachJersey(roster, 'Acme U', undefined), undefined);
    assert.equal(findProfileForCoachJersey(roster, 'Acme U', 24.5), undefined);
    assert.equal(findProfileForCoachJersey(undefined, 'Acme U', 24), undefined);
    assert.equal(findProfileForCoachJersey([], 'Acme U', 24), undefined);
  });

  await t.test('no athlete ships with the code and positions are never mapped to athletes', () => {
    assert.doesNotMatch(ROSTER, /playerName\s*:/);
    assert.doesNotMatch(ROSTER, /tendencyConfidence/);
    assert.doesNotMatch(ROSTER, /GEORGIA_TECH_ROSTER|OHIO_STATE_ROSTER|mapPositionsToRoster|getRosterForTeam/);
    for (const name of REMOVED_NAMES) {
      assert.ok(!ROSTER.includes(name) && !FIELD.includes(name), `${name} must not appear in the field code`);
    }
    assert.doesNotMatch(FIELD, /defenderJersey/);
    assert.doesNotMatch(FIELD, /positionToRosterMap|activeRoster/);
  });

  await t.test('no default team is invented for a snap that has none', () => {
    assert.doesNotMatch(FIELD, /\|\|\s*'(?:Georgia Tech|Ohio State)'/);
    assert.doesNotMatch(FILM_ROOM, /\|\|\s*'(?:Georgia Tech|Ohio State)'/);
    assert.match(FILM_ROOM, /offenseTeam=\{selectedSnap\.offenseTeam \|\| undefined\}/);
  });

  await t.test('rendering with a defense team and a real roster shows no athlete until the coach assigns one', () => {
    const html = renderToString(React.createElement(LocaleProvider, {
      fixedInitialLocale: 'pt-BR',
      children: React.createElement(TacticalField2D as React.ComponentType<Record<string, unknown>>, {
        defenseTeam: 'Acme U', offenseTeam: 'Other U', customRoster: [profile('Acme U', 24, 'Real Corner Name')]
      })
    }));
    assert.ok(!html.includes('Real Corner Name'), 'a roster athlete is never placed by position');
    for (const name of REMOVED_NAMES) assert.ok(!html.includes(name), name);
    const bare = renderToString(React.createElement(LocaleProvider, {
      fixedInitialLocale: 'pt-BR', children: React.createElement(TacticalField2D as React.ComponentType<Record<string, unknown>>, {})
    }));
    for (const name of REMOVED_NAMES) assert.ok(!bare.includes(name), name);
  });
});
