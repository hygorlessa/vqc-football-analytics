import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Regression: two sibling components keyed by the same snapId make React keep the old DOM node on every
// snap switch, so the Down & Distance form was duplicated (page grew by one box per snap visited).
test('Film Room per-snap sibling components use distinct keys', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'pages', 'FilmRoom.tsx'), 'utf8');
  const keyFor = (component: string) => {
    const m = src.match(new RegExp(`<${component}[^>]*?\\skey=\\{([^}]+)\\}`, 's'));
    assert.ok(m, `${component} must have a key`);
    return m![1].replace(/\s+/g, '');
  };
  const situation = keyFor('CoachSnapSituationEditor');
  const layout = keyFor('CoachFieldLayoutPanel');
  assert.notEqual(situation, layout);
  assert.match(situation, /snapId/);
  assert.match(layout, /snapId/);
  assert.notEqual(situation, 'selectedSnap.snapId', 'a bare snapId key collides with the other per-snap siblings');
  assert.notEqual(layout, 'selectedSnap.snapId', 'a bare snapId key collides with the other per-snap siblings');
});
