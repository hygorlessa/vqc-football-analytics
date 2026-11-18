import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  describeTaggerRead, geometryFromLabels, isBaseDefense, isRead, offsetSideFromBackfield, parseDefensivePersonnel, parsePersonnel
} from '../src/components/field/filmTaggerFieldModel';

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

test('the field draws from this model, never from personnel first', () => {
  const src = fs.readFileSync('src/components/field/TacticalField2D.tsx', 'utf8');
  assert.match(src, /return geometryFromLabels\(\{ formation, formationFamily, personnel: baseOffensivePersonnel, distribution: atSnapDistribution \}\)/);
  assert.match(src, /offsetSideFromBackfield\(backfield\)/);
  assert.match(src, /isBaseDefense\(baseDefensivePersonnel\)/);
  assert.doesNotMatch(src, /p\.includes\('10P'\)/);
});
