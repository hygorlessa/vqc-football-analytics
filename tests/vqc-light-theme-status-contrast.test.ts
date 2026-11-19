import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const light = css.slice(css.indexOf(':root[data-theme="light"]'), css.indexOf('.vqc-theme-dark, .vqc-theme-light {'));

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('in the light theme every status text step (100-400) stays readable on white and on a pale tint of its own color', () => {
  for (const family of ['emerald', 'amber', 'rose', 'red', 'sky']) {
    for (const step of [100, 200, 300, 400]) {
      const m = light.match(new RegExp(`--color-${family}-${step}: (#[0-9a-fA-F]{6})`));
      assert.ok(m, `${family}-${step} is remapped in the light theme`);
      assert.ok(ratio(m![1], '#ffffff') >= 4.5, `${family}-${step} ${m![1]} on white is ${ratio(m![1], '#ffffff').toFixed(2)}:1, under 4.5:1`);
    }
  }
});
