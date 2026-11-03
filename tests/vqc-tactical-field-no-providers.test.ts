import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { TacticalField2D } from '../src/components/field/TacticalField2D';

// Regression: the P8.4 desktop Film Room harness mounts TacticalField2D without AuthProvider/TeamContextProvider.
// The local-play store must degrade to "nothing persisted" instead of throwing.
test('TacticalField2D renders without auth and team providers', () => {
  const html = renderToString(React.createElement(TacticalField2D as React.ComponentType<Record<string, unknown>>, {}));
  assert.ok(html.length > 1000);
  assert.ok(!html.includes('must be used within'));
});
