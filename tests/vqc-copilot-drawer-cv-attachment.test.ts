import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { CoachCopilotDrawer } from '../src/components/copilot/CoachCopilotDrawer';

test('Copilot drawer shows the CV attachment control without any attachment or storage', () => {
  const html = renderToString(React.createElement(CoachCopilotDrawer as React.ComponentType<Record<string, unknown>>, {
    isOpen: true, onClose: () => {}, opponent: 'Georgia Tech', snaps: [], tendencies: [], vulnerabilities: []
  }));
  assert.match(html, /Anexar candidatos CV/);
  assert.match(html, /data-testid="cv-attachment"/);
  assert.ok(!html.includes('candidatos válidos'), 'no attachment summary before a file is chosen');
  assert.ok(!html.includes('data-testid="cv-evidence"'), 'no evidence block without a response');
});
