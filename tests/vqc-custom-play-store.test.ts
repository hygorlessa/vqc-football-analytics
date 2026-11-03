import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_DESIGNS_BASE,
  LEGACY_CUSTOM_DESIGNS_KEY,
  readScopedList,
  scopedStorageKey,
  writeScopedList
} from '../src/components/playbook/customPlayStore';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => { data.set(k, v); },
    dump: () => Object.fromEntries(data)
  };
}

test('custom play store is scoped to user and team and never touches the legacy shared key', async (t) => {
  await t.test('keys differ per user and per team', () => {
    const a = scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u1', 't1');
    assert.notEqual(a, scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u2', 't1'));
    assert.notEqual(a, scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u1', 't2'));
    assert.notEqual(a, LEGACY_CUSTOM_DESIGNS_KEY);
  });

  await t.test('no owner means no key and nothing persisted', () => {
    assert.equal(scopedStorageKey(CUSTOM_DESIGNS_BASE, null, 't1'), null);
    assert.equal(scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u1', ''), null);
    assert.equal(scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u:1', 't1'), null, 'separator characters are rejected to avoid key collisions');
    const storage = memoryStorage();
    assert.equal(writeScopedList(storage, null, [{ id: 'x' }]), false);
    assert.deepEqual(storage.dump(), {});
    assert.deepEqual(readScopedList(storage, null), []);
  });

  await t.test('another user of the same browser does not see the design', () => {
    const storage = memoryStorage();
    const mine = scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u1', 't1');
    const theirs = scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u2', 't1');
    assert.equal(writeScopedList(storage, mine, [{ id: 'p1' }]), true);
    assert.deepEqual(readScopedList(storage, mine), [{ id: 'p1' }]);
    assert.deepEqual(readScopedList(storage, theirs), []);
  });

  await t.test('legacy shared data is left untouched and invisible to the scoped read', () => {
    const legacy = JSON.stringify([{ id: 'old', name: 'Old' }]);
    const storage = memoryStorage({ [LEGACY_CUSTOM_DESIGNS_KEY]: legacy });
    const key = scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u1', 't1');
    assert.deepEqual(readScopedList(storage, key), []);
    writeScopedList(storage, key, [{ id: 'new' }]);
    assert.equal(storage.getItem(LEGACY_CUSTOM_DESIGNS_KEY), legacy);
  });

  await t.test('corrupt or non-list storage reads as empty, and write failures are reported', () => {
    const key = scopedStorageKey(CUSTOM_DESIGNS_BASE, 'u1', 't1')!;
    assert.deepEqual(readScopedList(memoryStorage({ [key]: '{not json' }), key), []);
    assert.deepEqual(readScopedList(memoryStorage({ [key]: '{"a":1}' }), key), []);
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    assert.equal(writeScopedList(full, key, [{ id: 'x' }]), false);
  });
});
