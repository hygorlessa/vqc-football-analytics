import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  censusSpots, describeTaggerRead, geometryFromLabels, isBaseDefense, isOffenseUnread, isRead, offsetSideFromBackfield, parseDefensivePersonnel, parsePersonnel
} from '../src/components/field/filmTaggerFieldModel';
import type { OffenseCensus } from '../server/football/playerCensus';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { TacticalField2D } from '../src/components/field/TacticalField2D';

// The labels the Film Tagger stored for the first real test film (labels only, no frames or video).
const tagger = {
  formation: 'DOUBLES / 2x2', formationFamily: 'DOUBLES / 2x2', backfield: 'SHOTGUN OFFSET RIGHT', offensivePersonnel: '10P',
  front: 'EVEN', coverage: 'COVER 4 QUARTERS', defensivePersonnel: '4-2-5 NICKEL'
};

test('the real Tagger read (Doubles 2x2 with 10P) is drawn as Doubles, not Empty', () => {
  assert.equal(geometryFromLabels({ formation: tagger.formation, formationFamily: tagger.formationFamily, personnel: tagger.offensivePersonnel }), 'DOUBLES');
});

test('personnel is backs then tight ends: only a set with no back is Empty', () => {
  assert.deepEqual(parsePersonnel('10P'), { backs: 1, tightEnds: 0 });
  assert.deepEqual(parsePersonnel('11P'), { backs: 1, tightEnds: 1 });
  assert.deepEqual(parsePersonnel('01P'), { backs: 0, tightEnds: 1 });
  assert.equal(parsePersonnel('UNKNOWN'), null);
  assert.equal(parsePersonnel(''), null);
  assert.equal(geometryFromLabels({ formation: 'UNKNOWN', personnel: '10P' }), 'TRIPS', '10P alone says nothing about the shape');
  assert.equal(geometryFromLabels({ formation: 'UNKNOWN', personnel: '00P' }), 'EMPTY');
  // no formation name but a receiver count read from the players: 2x2 is doubles, not the personnel default (trips)
  assert.equal(geometryFromLabels({ formation: 'UNKNOWN', formationFamily: 'UNKNOWN', personnel: '10P', distribution: '2X2' }), 'DOUBLES');
  assert.equal(geometryFromLabels({ formation: 'UNKNOWN', personnel: '10P', distribution: '1x3' }), 'TRIPS');
  assert.equal(geometryFromLabels({ formation: 'UNKNOWN', personnel: '12P', distribution: 'UNKNOWN' }), 'HEAVY', 'an unknown count changes nothing');
  assert.equal(geometryFromLabels({ formation: 'TRIPS RIGHT', personnel: '10P', distribution: '2X2' }), 'TRIPS', 'a read name still wins over the count');
  assert.equal(geometryFromLabels({ formation: '', personnel: '12P' }), 'HEAVY');
  assert.equal(geometryFromLabels({ formation: 'UNKNOWN', personnel: '21P' }), 'HEAVY');
});

test('the formation name wins over personnel, in the order the model names it', () => {
  const g = (formation: string, personnel = '11P', formationFamily = '') => geometryFromLabels({ formation, formationFamily, personnel });
  assert.equal(g('TRIPS RIGHT'), 'TRIPS');
  assert.equal(g('TRIPS LEFT', '10P'), 'TRIPS');
  assert.equal(g('3x1 STRONG'), 'TRIPS');
  assert.equal(g('EMPTY 3x2', '10P'), 'EMPTY');
  assert.equal(g('DOUBLES 2X2', '00P'), 'DOUBLES', 'a named formation is not overridden by personnel');
  assert.equal(g('BUNCH RIGHT'), 'BUNCH');
  assert.equal(g('STACK RIGHT'), 'STACK');
  assert.equal(g('TREY RIGHT'), 'TREY');
  assert.equal(g('I-FORM', '21P'), 'HEAVY');
  assert.equal(g('UNKNOWN', '11P', 'DOUBLES'), 'DOUBLES');
  // "ACE" and "PRO" only as words: they used to match inside other words
  assert.equal(g('SPACED TRIPS'), 'TRIPS');
  assert.equal(g('PROTECTED DOUBLES'), 'DOUBLES');
  assert.equal(g('ACE', '12P'), 'ACE');
  assert.equal(g('PRO TWINS'), 'SLOT');
});

test('the side of an offset back comes from the label, and is null when the label does not say', () => {
  assert.equal(offsetSideFromBackfield('SHOTGUN OFFSET RIGHT'), 'RIGHT');
  assert.equal(offsetSideFromBackfield('PISTOL OFFSET_LEFT'), 'LEFT');
  assert.equal(offsetSideFromBackfield('offset-right'), 'RIGHT');
  for (const none of ['SHOTGUN', 'UNDER CENTER', 'UNKNOWN', '', undefined, null]) assert.equal(offsetSideFromBackfield(none), null, String(none));
});

test('defensive personnel: 4-2-5 is nickel, 4-3 is base, and numbers that do not add to 11 are not read', () => {
  assert.deepEqual(parseDefensivePersonnel('4-2-5 NICKEL'), { dl: 4, lb: 2, db: 5 });
  assert.deepEqual(parseDefensivePersonnel('4-3 BASE'), { dl: 4, lb: 3, db: 4 });
  assert.deepEqual(parseDefensivePersonnel('3-4'), { dl: 3, lb: 4, db: 4 });
  assert.deepEqual(parseDefensivePersonnel('4-1-6 DIME'), { dl: 4, lb: 1, db: 6 });
  for (const bad of ['UNKNOWN', '', '9-9-9', '4-4-4', undefined]) assert.equal(parseDefensivePersonnel(bad), null, String(bad));
  assert.equal(isBaseDefense('4-3 BASE'), true);
  assert.equal(isBaseDefense('4-2-5 NICKEL'), false);
  assert.equal(isBaseDefense('UNKNOWN'), false);
});

test('only what the model really read is listed as the basis of the drawing', () => {
  assert.deepEqual(describeTaggerRead(tagger), {
    offense: ['DOUBLES / 2x2', 'SHOTGUN OFFSET RIGHT', '10P'],
    defense: ['EVEN', 'COVER 4 QUARTERS', '4-2-5 NICKEL']
  });
  assert.deepEqual(describeTaggerRead({ formation: 'UNKNOWN', front: ' ', coverage: 'NONE' }), { offense: [], defense: [] });
  assert.equal(isRead('UNKNOWN'), false);
  assert.equal(isRead('COVER 3'), true);
});

// The list the Tagger stored for the D05 development snap when it named no formation (roles and screen sides only).
const d05Census: OffenseCensus = {
  source: 'AI_HYPOTHESIS', defenseOnScreen: 'LEFT', orientationEvidence: 'Yard lines run up-down; offense on the right facing left.', evidenceFrameIndices: [9],
  players: [
    { role: 'OL', across: 'SCREEN_TOP', placement: 'ATTACHED', frameIndex: 9 }, { role: 'OL', across: 'SCREEN_TOP', placement: 'ATTACHED', frameIndex: 9 },
    { role: 'OL', across: 'CENTER', placement: 'ATTACHED', frameIndex: 9 },
    { role: 'OL', across: 'SCREEN_BOTTOM', placement: 'ATTACHED', frameIndex: 9 }, { role: 'OL', across: 'SCREEN_BOTTOM', placement: 'ATTACHED', frameIndex: 9 },
    { role: 'QB', across: 'CENTER', placement: 'BACKFIELD', frameIndex: 9 }, { role: 'RB', across: 'SCREEN_BOTTOM', placement: 'BACKFIELD', frameIndex: 9 },
    { role: 'WR', across: 'SCREEN_TOP', placement: 'DETACHED', frameIndex: 9 }, { role: 'TE', across: 'SCREEN_BOTTOM', placement: 'ATTACHED', frameIndex: 9 },
    { role: 'WR', across: 'SCREEN_BOTTOM', placement: 'DETACHED', frameIndex: 9 }
  ]
};

test('an offense with no formation name, family or receiver count is unread; any one of them makes it read', () => {
  assert.equal(isOffenseUnread({ formation: 'UNKNOWN', formationFamily: 'UNKNOWN', atSnapDistribution: 'UNKNOWN' }), true);
  assert.equal(isOffenseUnread({}), true);
  assert.equal(isOffenseUnread({ formation: 'UNKNOWN', atSnapDistribution: '2X2' }), false);
  assert.equal(isOffenseUnread({ formation: 'TRIPS RIGHT' }), false);
});

test('the listed players are placed by side and band, never invented: 10 listed, 10 drawn, offense moving left on screen', () => {
  const { spots, skipped } = censusSpots(d05Census, 'LEFT');
  assert.equal(skipped, 0);
  assert.equal(spots.length, 10);
  assert.deepEqual(spots.filter((s) => s.role === 'OL').map((s) => s.x), [288, 324, 360, 396, 432]);
  // Offense moves left: SCREEN_BOTTOM is the offense's left, SCREEN_TOP its right (x grows to the offense's right).
  const wr = spots.filter((s) => s.role === 'WR');
  assert.deepEqual(wr.map((s) => s.x).sort((a, b) => a - b), [90, 630]);
  assert.equal(spots.find((s) => s.role === 'TE')!.x, 252);
  assert.equal(spots.find((s) => s.role === 'RB')!.x, 324);
  const qb = spots.find((s) => s.role === 'QB')!;
  assert.deepEqual([qb.x, qb.y], [360, 270]);
  assert.equal(new Set(spots.map((s) => s.id)).size, 10);
});

test('mirroring the offense direction mirrors the sides', () => {
  const left = censusSpots(d05Census, 'LEFT').spots.find((s) => s.role === 'TE')!.x;
  const right = censusSpots(d05Census, 'RIGHT').spots.find((s) => s.role === 'TE')!.x;
  assert.equal(left, 252);
  assert.equal(right, 468);
});

test('without a usable direction only the center line is placed, and the rest is counted as skipped', () => {
  const noDirection: OffenseCensus = { ...d05Census, defenseOnScreen: 'UNKNOWN', orientationEvidence: '' };
  const { spots, skipped } = censusSpots(noDirection, null);
  assert.equal(spots.length, 2 + 0, 'center OL and QB only');
  assert.equal(skipped, 8);
  // A coach direction on the wrong axis for the listed sides is a conflict: nothing off-center is placed either.
  const conflict = censusSpots(d05Census, 'UP');
  assert.equal(conflict.spots.length, 2);
});

test('rendered: an unread offense draws the 10 listed players plus the read defense, not the 11 template ones', () => {
  const html = (props: Record<string, unknown>) => renderToString(React.createElement(TacticalField2D as React.ComponentType<Record<string, unknown>>, {
    snapId: 'SNAP-X', formation: 'UNKNOWN', formationFamily: 'UNKNOWN', atSnapDistribution: 'UNKNOWN', baseFront: 'EVEN',
    baseDefensivePersonnel: '4-2-5 NICKEL', ...props
  }));
  const offenseCount = (markup: string) => (markup.match(/aria-label="Ataque:/g) ?? []).length;
  const unread = html({ offenseCensus: d05Census, coachFacing: 'LEFT' });
  assert.equal(offenseCount(unread), 10, 'only what the Tagger listed');
  assert.match(unread, /Sem leitura da formação/);
  assert.match(unread, /não desenha um modelo/);
  assert.equal(offenseCount(html({})), 0, 'no list and no formation: the offense is not drawn at all');
  assert.equal(offenseCount(html({ formation: 'DOUBLES / 2x2' })), 11, 'a read formation keeps the template');
  assert.equal(offenseCount(html({ illustrative: true, snapId: undefined })), 11, 'the no-data example keeps the template');
});

test('the field drops the template offense when it is unread and shows only the listed players', () => {
  const src = fs.readFileSync('src/components/field/TacticalField2D.tsx', 'utf8');
  assert.match(src, /isOffenseUnread\(\{ formation, formationFamily, atSnapDistribution \}\)/);
  assert.match(src, /list\.filter\(\(p\) => p\.side === 'DEFENSE'\), \.\.\.listed/);
  assert.match(src, /effectivePlayType !== 'UNKNOWN' && !offenseUnread/);
  const room = fs.readFileSync('src/pages/FilmRoom.tsx', 'utf8');
  assert.match(room, /offenseCensus=\{selectedSnap\.offenseCensus\}/);
});

test('the field draws from this model, never from personnel first', () => {
  const src = fs.readFileSync('src/components/field/TacticalField2D.tsx', 'utf8');
  assert.match(src, /return geometryFromLabels\(\{ formation, formationFamily, personnel: baseOffensivePersonnel, distribution: atSnapDistribution \}\)/);
  assert.match(src, /offsetSideFromBackfield\(backfield\)/);
  assert.match(src, /isBaseDefense\(baseDefensivePersonnel\)/);
  assert.doesNotMatch(src, /p\.includes\('10P'\)/);
});
