import test from 'node:test';
import assert from 'node:assert/strict';
import { COACH_TIPS, pickTip, readDismissed, writeDismissed } from '../src/components/copilot/coachTips';

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

test('tips have unique ids and non-empty text', () => {
  const ids = Object.values(COACH_TIPS).flat().map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const tip of Object.values(COACH_TIPS).flat()) assert.ok(tip.text.length > 10);
});

test('pickTip rotates through the page tips, wraps around and skips dismissed ones', () => {
  const none = new Set<string>();
  const [a, b, c] = COACH_TIPS.games;
  assert.equal(pickTip('games', none, 0)?.id, a.id);
  assert.equal(pickTip('games', none, 1)?.id, b.id);
  assert.equal(pickTip('games', none, 3)?.id, a.id);
  assert.equal(pickTip('games', none, -1)?.id, c.id);
  assert.equal(pickTip('games', new Set([a.id]), 0)?.id, b.id);
  assert.equal(pickTip('games', new Set(COACH_TIPS.games.map((t) => t.id)), 0), null);
});

test('dismissals persist and survive blocked or corrupt storage', () => {
  const store = memory();
  writeDismissed(store, new Set(['games-upload']));
  assert.deepEqual([...readDismissed(store)], ['games-upload']);
  assert.deepEqual([...readDismissed(null)], []);
  store.setItem('vqc-coach-tips-dismissed', '{not json');
  assert.deepEqual([...readDismissed(store)], []);
  store.setItem('vqc-coach-tips-dismissed', '[1,"ok",null]');
  assert.deepEqual([...readDismissed(store)], ['ok']);
  assert.doesNotThrow(() => writeDismissed({ getItem: () => null, setItem: () => { throw new Error('blocked'); } }, new Set(['x'])));
});
