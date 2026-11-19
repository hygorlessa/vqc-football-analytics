import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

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
const step = (family: string, n: number) => light.match(new RegExp(`--color-${family}-${n}: (#[0-9a-fA-F]{6})`))?.[1];

// Families whose steps follow the team color (see the team-themed block) or the slate remap; every other family must be listed in the light block.
const THEMED = new Set(['slate', 'cyan', 'blue', 'indigo']);
const FAMILIES = ['emerald', 'amber', 'rose', 'red', 'sky', 'purple', 'violet', 'fuchsia', 'pink', 'orange', 'yellow', 'teal', 'lime', 'green'];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (p.endsWith('.tsx')) out.push(p);
  }
  return out;
}

test('in the light theme every status text step (100-400) reads on white and on the page gray (4.5:1)', () => {
  for (const family of FAMILIES) {
    for (const n of [100, 200, 300, 400]) {
      const hex = step(family, n);
      assert.ok(hex, `${family}-${n} is remapped in the light theme`);
      for (const bg of ['#ffffff', '#f5f5f5']) assert.ok(ratio(hex!, bg) >= 4.5, `${family}-${n} ${hex} on ${bg} is ${ratio(hex!, bg).toFixed(2)}:1, under 4.5:1`);
    }
  }
});

test('in the light theme the 800-950 backgrounds are pale tints, so the dark text above sits on a light surface', () => {
  for (const family of FAMILIES) {
    for (const n of [800, 900, 950]) {
      const hex = step(family, n);
      assert.ok(hex, `${family}-${n} is remapped in the light theme`);
      assert.ok(lum(hex!) >= 0.6, `${family}-${n} ${hex} is too dark for a light-theme background`);
    }
    // text on the darkest tint of its own family
    assert.ok(ratio(step(family, 400)!, step(family, 950)!) >= 4.5, `${family}-400 on ${family}-950`);
  }
});

test('a color family used for text or backgrounds in the app cannot be forgotten in the light theme', () => {
  const used = new Set<string>();
  for (const file of sourceFiles(new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
    for (const m of readFileSync(file, 'utf8').matchAll(/(?<![\w-])(?:text|bg|border)-([a-z]+)-(?:100|200|300|400|800|900|950)(?![\d])/g)) used.add(m[1]);
  }
  const palette = new Set([...FAMILIES, ...THEMED, 'gray', 'zinc', 'neutral', 'stone', 'white', 'black']);
  for (const family of used) {
    if (!palette.has(family) && /^(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)$/.test(family)) assert.fail(`${family} is used but has no light-theme remap`);
    if (FAMILIES.includes(family)) assert.ok(step(family, 400), `${family} is used but is not remapped in the light theme`);
  }
  assert.ok(![...used].some((f) => ['gray', 'zinc', 'neutral', 'stone'].includes(f)), 'a gray family other than slate is used and would not follow the theme');
});

test('light theme: the team color is darkened as text, and a red team gets dark-cyan error text, never the pale dark-theme cyan', () => {
  assert.match(css, /:root\[data-theme="light"\] \[class~="text-cyan-400"\][\s\S]*?color-mix\(in srgb, var\(--team-primary, #22d3ee\) 40%, black\)/);
  assert.match(css, /:root\[data-theme="light"\] \.team-themed\[data-team-red="true"\] \{[\s\S]*?--color-rose-400: #0e7490/);
  assert.match(css, /\[class~="bg-indigo-600"\][\s\S]*?--team-accent-contrast/);
});
