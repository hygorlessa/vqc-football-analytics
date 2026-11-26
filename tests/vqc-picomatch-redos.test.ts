import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const picomatch = require('picomatch') as (pattern: string) => (input: string) => boolean;

/** Temporary guard for GHSA-fc5q-39xc-vjpf; see vendor/README.md for why this copy exists and when to remove it. */
test('the installed picomatch is the vendored, patched copy', () => {
  const installed = JSON.parse(readFileSync(require.resolve('picomatch/package.json'), 'utf8'));
  assert.equal(installed.version, '4.0.8-vqc.1');
  const root = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(root.dependencies.picomatch, 'file:vendor/picomatch-4.0.8-vqc.1.tgz');
  assert.equal(root.overrides.picomatch, '$picomatch', 'every picomatch in the tree resolves to the vendored copy');
});

test('repeated extglobs with a branch holding its own * no longer backtrack exponentially', () => {
  for (const pattern of ['+(*a)', '*(*a)', '+(a*)']) {
    const input = 'a'.repeat(34) + '!';
    const started = Date.now();
    picomatch(pattern)(input);
    // unpatched picomatch needs seconds to minutes for this input
    assert.ok(Date.now() - started < 250, `${pattern} took ${Date.now() - started} ms`);
  }
});

test('ordinary globs behave as before', () => {
  const cases: Array<[string, string, boolean]> = [
    ['*.js', 'a.js', true], ['*.js', 'a.ts', false], ['**/*.ts', 'src/a/b.ts', true], ['+(a|b)', 'abba', true],
    ['@(x|y).js', 'x.js', true], ['!(a)', 'b', true], ['*(a)', 'aaa', true], ['+(*)', 'abc', true],
    ['src/**/*.{ts,tsx}', 'src/a/b.tsx', true]
  ];
  for (const [pattern, input, expected] of cases) assert.equal(picomatch(pattern)(input), expected, `${pattern} vs ${input}`);
});
