import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PixelFootballMascot, type MascotMood } from '../src/components/copilot/PixelFootballMascot';

const html = (mood: MascotMood) => renderToStaticMarkup(React.createElement(PixelFootballMascot, { mood }));

test('every mascot mood renders and only its own overlay appears', () => {
  const moods: MascotMood[] = ['idle', 'thinking', 'talking', 'celebrating', 'puzzled', 'writing', 'hiding', 'peeking', 'key'];
  for (const m of moods) assert.ok(html(m).includes('<svg'), m);
  assert.ok(html('thinking').includes('class="vqc-dot-1"'));
  assert.ok(!html('idle').includes('class="vqc-dot-1"'));
  assert.ok(html('celebrating').includes('class="vqc-sparkle"'));
  assert.ok(!html('puzzled').includes('class="vqc-sparkle"'));
  assert.ok(html('puzzled').includes('vqc-puzzled'));
  assert.ok(html('writing').includes('data-testid="mascot-clipboard"') && html('writing').includes('vqc-writing'));
  assert.ok(!html('idle').includes('mascot-clipboard'));
  assert.ok(html('idle').includes('vqc-look'));
});

test('animations are switched off for people who ask for reduced motion', () => {
  assert.match(html('idle'), /prefers-reduced-motion: reduce[\s\S]*animation: none !important/);
});
