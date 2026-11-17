import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('every menu item has its own icon, and the ones that were confusing were replaced', () => {
  const src = fs.readFileSync('src/components/Navigation.tsx', 'utf8');
  const icons = [...src.matchAll(/\{tab:'[\w-]+',label:'[^']+',icon:<(\w+) /g)].map((m) => m[1]);
  assert.equal(icons.length, 18, 'all 18 menu items found'); // 16 + Calendar + Start
  assert.equal(new Set(icons).size, icons.length, `icons repeat: ${icons.join(',')}`);
  for (const [label, icon] of [['Player Profiles', 'IdCard'], ['Opponents', 'Swords'], ['Game Plan Board', 'ClipboardList'], ['Special Teams', 'FieldGoalPost'], ['Vulnerabilities', 'ShieldAlert'], ['Advance Scout', 'Binoculars'], ['QC Queue', 'ListChecks'], ['Team & Staff RBAC', 'UsersRound']]) {
    assert.match(src, new RegExp(`label:'${label}',icon:<${icon} `), label);
  }
});
