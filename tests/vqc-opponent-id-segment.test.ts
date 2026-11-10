/** An opponent id is one Firestore path segment: no separators, no dots-only names, no reserved shapes. Pure unit test, no emulator. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {isSafeOpponentId} from '../server/db/opponentId';

test('accepts the ids the server generates and plain tokens', () => {
  for (const ok of ['OPP-6f1c2b9e-1111-4222-8333-444455556666', 'abc', 'A_b-1', 'x'.repeat(128)]) {
    assert.equal(isSafeOpponentId(ok), true, ok);
  }
});

test('refuses path-like, reserved and malformed ids', () => {
  const bad: unknown[] = ['', 'a/b', 'x/memberships/y', '/abs', 'a\\b', '.', '..', '.hidden', '__name__', '-leading', 'a b', 'a?b', 'x'.repeat(129), 'é', null, undefined, 7, {}, ['a']];
  for (const value of bad) {
    assert.equal(isSafeOpponentId(value), false, String(value));
  }
});
