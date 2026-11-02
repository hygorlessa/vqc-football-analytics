import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addPlayToInstall, duplicateInstall, filterPlayDiagrams, moveInstallItem } from '../src/components/playbook/playbookState';
import type { PlayDiagram, PlayInstall } from '../server/playbooks/playDiagram';

function play(id: string, status: PlayDiagram['status'], overrides: Partial<PlayDiagram> = {}): PlayDiagram {
  return {
    diagramId: id, teamId: 'team-1', unit: 'OFFENSE', name: 'Inside Zone', tags: ['run'],
    notes: 'short yardage', own: { players: [], formationName: '2 SPREAD', receiverDistribution: '2X2', classificationEvidence: { source: 'COACH_AUTHORED', status: 'REVIEW_REQUIRED' } },
    opponent: { players: [], formationName: null, receiverDistribution: null, classificationEvidence: { source: 'COACH_AUTHORED', status: 'UNKNOWN' } },
    routes: [], status, revision: 1, ...overrides
  };
}

function install(): PlayInstall {
  return {
    installId: 'i-1', teamId: 'team-1', name: 'Thursday', description: '',
    sections: [{ sectionId: 'openers', name: 'Openers' }], items: [], status: 'DRAFT', revision: 0
  };
}

describe('playbook library and install selection', () => {
  it('searches name, formations, tags and notes while respecting unit and archive filters', () => {
    const items = [
      play('a', 'READY'),
      play('b', 'ARCHIVED', { name: 'Screen' }),
      play('c', 'READY', { unit: 'DEFENSE', name: 'Cover 3' })
    ];
    assert.deepEqual(filterPlayDiagrams(items, 'short', 'OFFENSE').map((item) => item.diagramId), ['a']);
    assert.deepEqual(filterPlayDiagrams(items, '2 spread', 'OFFENSE').map((item) => item.diagramId), ['a']);
    assert.deepEqual(filterPlayDiagrams(items, 'cover', 'DEFENSE').map((item) => item.diagramId), ['c']);
  });

  it('adds only ready same-team plays once and keeps the exact diagram revision', () => {
    const target = install();
    const added = addPlayToInstall(target, play('a', 'READY'), 'openers', () => 'item-1');
    assert.equal(added?.items.length, 1);
    assert.equal(added?.items[0].diagramRevision, 1);
    assert.equal(addPlayToInstall(added!, play('a', 'READY'), 'openers', () => 'item-2'), null);
    assert.equal(addPlayToInstall(target, play('draft', 'DRAFT'), 'openers', () => 'item-3'), null);
    assert.equal(addPlayToInstall(target, play('foreign', 'READY', { teamId: 'other' }), 'openers', () => 'item-4'), null);
  });

  it('reorders install items without losing IDs or source revisions and duplicates independently', () => {
    const base = install();
    const first = addPlayToInstall(base, play('a', 'READY'), 'openers', () => 'item-a')!;
    const second = addPlayToInstall(first, play('b', 'READY', { revision: 2 }), 'openers', () => 'item-b')!;
    const moved = moveInstallItem(second, 'item-b', 0, 'openers')!;
    assert.deepEqual(moved.items.map((item) => item.itemId), ['item-b', 'item-a']);
    assert.equal(moved.items[0].diagramRevision, 2);
    const duplicate = duplicateInstall(moved, (() => { let id = 0; return () => `copy-${++id}`; })());
    assert.notEqual(duplicate.installId, moved.installId);
    assert.notEqual(duplicate.items[0].itemId, moved.items[0].itemId);
    assert.equal(duplicate.items[0].diagramId, moved.items[0].diagramId);
  });
});
