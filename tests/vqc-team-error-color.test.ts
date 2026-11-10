import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isRedTeamColor, getTeamThemeAttrs, hexToHsl } from '../src/teams/TeamTheme';

const css = fs.readFileSync('src/index.css', 'utf8');
const team = (primaryColor?: string) => ({ primaryColor }) as never;

test('reds are detected, other colors are not', () => {
  for (const red of ['#dc2626', '#ef4444', '#b91c1c', '#dc143c', '#800000', '#ff0000', '#C8102E']) assert.equal(isRedTeamColor(red), true, red);
  for (const other of ['#22d3ee', '#2563eb', '#16a34a', '#f97316', '#eab308', '#7c3aed', '#ec4899', '#111827', '#ffffff', '#9ca3af', '#fecaca', '#3b0a0a']) assert.equal(isRedTeamColor(other), false, other);
  for (const bad of [undefined, '', 'red', '#fff', '#zzzzzz']) assert.equal(isRedTeamColor(bad as string | undefined), false, String(bad));
  assert.ok(Math.abs(hexToHsl('#ff0000').h) < 1 && hexToHsl('#00ff00').h === 120);
});

test('only a red team switches the error colors on; the default team does not', () => {
  assert.deepEqual(getTeamThemeAttrs(team('#dc2626')), { 'data-team-red': 'true' });
  assert.deepEqual(getTeamThemeAttrs(team('#2563eb')), {});
  assert.deepEqual(getTeamThemeAttrs(null), {});
});

test('for a red team the whole rose and red scales become cyan, with fixed values', () => {
  const block = css.slice(css.indexOf('.team-themed[data-team-red="true"] {'));
  const body = block.slice(0, block.indexOf('}'));
  for (const scale of ['rose', 'red']) {
    for (const step of ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']) {
      assert.match(body, new RegExp('--color-' + scale + '-' + step + ': #[0-9a-f]{6};'), scale + '-' + step);
    }
  }
  assert.match(body, /--color-rose-400: #22d3ee;/);
  assert.match(body, /--color-red-950: #083344;/);
  assert.doesNotMatch(body, /var\(--team/);
});
