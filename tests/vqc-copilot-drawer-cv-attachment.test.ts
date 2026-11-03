import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { CoachCopilotDrawer } from '../src/components/copilot/CoachCopilotDrawer';
import { LocaleProvider } from '../src/i18n/LocaleContext';

test('Copilot drawer shows the CV attachment control without any attachment or storage', () => {
  const drawer = React.createElement(CoachCopilotDrawer, {
    isOpen: true, onClose: () => {}, opponent: 'Georgia Tech', snaps: [], tendencies: [], vulnerabilities: []
  });
  const html = renderToString(React.createElement(LocaleProvider, { fixedInitialLocale: 'pt-BR', children: drawer }));
  assert.match(html, /Anexar candidatos CV/);
  const en = renderToString(React.createElement(LocaleProvider, { fixedInitialLocale: 'en-US', children: drawer }));
  assert.match(en, /Attach CV candidates/);
  assert.match(en, /Ask the Copilot about Georgia Tech/);
  assert.ok(!en.includes('Anexar candidatos CV'));
  assert.match(html, /data-testid="cv-attachment"/);
  assert.ok(!html.includes('candidatos válidos'), 'no attachment summary before a file is chosen');
  assert.ok(!html.includes('data-testid="cv-evidence"'), 'no evidence block without a response');
});
