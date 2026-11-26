import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/field/TacticalField2D.tsx', import.meta.url), 'utf8');

test('the counter-attack and the Play Designer draw their routes in any phase, not only after the snap', () => {
  assert.match(src, /const isPostSnap = effectiveTemporalPhase === 'POST_SNAP' \|\| autoCounterActive \|\| isDesignerMode;/);
});

test('a layer that is on without data says why instead of leaving the field unchanged', () => {
  for (const key of ['Zonas: cobertura UNKNOWN; nenhuma zona pode ser desenhada', 'Zonas: esta cobertura ainda não tem desenho no campinho', 'Rotas: conceito UNKNOWN; nenhuma rota observada pode ser desenhada', 'Rotas: aparecem em "No snap" e "Pós-snap"']) {
    assert.ok(src.includes(key), key);
  }
  assert.match(src, /layerNotes\.map\(/);
});

test('the Gaps layer draws the occupancy of the drawn defense on the field', () => {
  assert.match(src, /readGapOccupancy\(players\)/);
  assert.match(src, /gap-occupancy-layer/);
  assert.match(src, /showGapMatrix && \(\s*<g className="gap-occupancy-layer/);
});

test('the Play Designer can create a route: pick a player, click points, Enter finishes, Backspace undoes, Esc cancels', () => {
  assert.match(src, /const \[drawnRoutes, setDrawnRoutes\]/);
  assert.match(src, /e\.key === 'Enter'[\s\S]*finishDrawnRoute\(\)/);
  assert.match(src, /e\.key === 'Backspace' && routeDrawFor/);
  assert.match(src, /e\.key === 'Escape'/);
  assert.match(src, /onClick=\{handleFieldClick\}/);
  assert.match(src, /drawnRoutes: Object\.keys\(drawnRoutes\)\.length \? drawnRoutes : undefined/);
  // while a route is being drawn a press on another marker is a point, never a switch of player
  assert.match(src, /if \(!routeDrawFor\) \{\s*setRouteDrawFor\(p\.id\);/);
});
