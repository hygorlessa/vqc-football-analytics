import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const files = ['src/pages/PlaybookStudio.tsx', 'src/components/playbook/PlayLibrary.tsx', 'src/components/playbook/InstallBuilder.tsx'];

test('the playbook screens use the shared dark palette instead of their own hex colors and tiny type', () => {
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /bg-\[#/, f);
    assert.doesNotMatch(s, /text-\[1[01]px\]/, f);
    assert.doesNotMatch(s, /indigo-/, f);
  }
});

test('the studio keeps its read-only gate, saves and exports untouched', () => {
  const s = fs.readFileSync('src/pages/PlaybookStudio.tsx', 'utf8');
  assert.match(s, /const readOnly = !canEditPlaybook\(activeMembership\)/);
  for (const call of ['api.savePlayDiagram', 'api.saveFormationTemplate', 'api.savePlayInstall', 'api.getPlayDiagrams']) assert.ok(s.includes(call), call);
  assert.match(s, /aria-pressed=\{section === value\}/);
  assert.match(s, /aria-pressed=\{unit === item\.value\}/);
});
