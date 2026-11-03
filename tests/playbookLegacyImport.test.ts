import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { convertLegacyDesign, fingerprintLegacySource, parseLegacyDesigns } from '../src/components/playbook/legacyPlayImport';

describe('safe legacy play import', () => {
  it('reads only supported source records and leaves localStorage outside the importer', () => {
    const raw = JSON.stringify([{ id: 'old-1', name: 'Zone', formation: '2 SPREAD', positions: { LT: { x: 360, y: 320 } } }]);
    const parsed = parseLegacyDesigns(raw);
    assert.equal(parsed.designs.length, 1);
    assert.equal(fingerprintLegacySource(raw), fingerprintLegacySource(raw));
    assert.notEqual(fingerprintLegacySource(raw), fingerprintLegacySource('[]'));
  });

  it('preserves named source positions, imports no guessed opponent or routes, and marks the diagram incomplete', () => {
    const source = {
      id: 'legacy-7', name: 'Counter', formation: '2 SPREAD',
      positions: { LT: { x: 360, y: 320 }, QB: { x: 360, y: 250 } },
      routes: { X: { x: 400, y: 110 } }, notes: 'coach note'
    };
    const converted = convertLegacyDesign(source, 'team-1');
    assert.equal(converted.status, 'DRAFT');
    assert.equal(converted.own.players.length, 2);
    assert.equal(converted.own.players[0].position, 'LT');
    assert.equal(converted.opponent.players.length, 0);
    assert.equal(converted.routes.length, 0);
    assert.equal(converted.own.classificationEvidence.status, 'UNKNOWN');
    assert.match(converted.notes, /coach note/);
  });

  it('does not invent coordinates for malformed source positions', () => {
    const converted = convertLegacyDesign({
      id: 'legacy-invalid', name: 'Unfinished', positions: { X: { x: Number.NaN, y: 100 } }
    }, 'team-1');
    assert.equal(converted.own.players.length, 0);
    assert.equal(converted.opponent.players.length, 0);
    assert.match(converted.notes, /[Pp]osições sem coordenadas válidas/);
  });
});
