import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PlayDiagram, PlayInstall } from '../server/playbooks/playDiagram';
import { PlayLibrary } from '../src/components/playbook/PlayLibrary';
import { InstallBuilder } from '../src/components/playbook/InstallBuilder';
import { canEditPlaybook, PLAYBOOK_WRITE_ROLES } from '../src/components/playbook/playbookPermissions';
import { createEmptyPlay } from '../src/components/playbook/playDiagramState';
import { LocaleProvider } from '../src/i18n/LocaleContext';

const API = readFileSync(new URL('../server/routes/api.ts', import.meta.url), 'utf8');
const STUDIO = readFileSync(new URL('../src/pages/PlaybookStudio.tsx', import.meta.url), 'utf8');

const diagram = { ...createEmptyPlay('t1', 'OFFENSE').diagram, diagramId: 'D1', name: 'Jogada Teste', status: 'READY' } as PlayDiagram;
const install = { installId: 'I1', teamId: 't1', name: 'Install A', description: '', sections: [{ sectionId: 's1', name: 'Openers' }], items: [], status: 'DRAFT', revision: 1 } as unknown as PlayInstall;
const noop = () => undefined;
const render = (node: React.ReactElement) => renderToStaticMarkup(React.createElement(LocaleProvider, { fixedInitialLocale: 'pt-BR', children: node }));
const library = (readOnly: boolean, diagrams = [diagram]) => render(React.createElement(PlayLibrary, {
  diagrams, unit: 'OFFENSE', query: '', onQueryChange: noop, onCreate: noop, onEdit: noop, onArchive: noop, onDuplicate: noop,
  onImportLegacy: noop, onAddToInstall: noop, readOnly }));

test('read-only roles are not offered buttons that cannot work', async (t) => {
  await t.test('only active head coach and coordinator can edit, and the list matches the server', () => {
    const member = (role: string, status = 'ACTIVE') => ({ role, status }) as never;
    for (const role of ['HEAD_COACH', 'COORDINATOR']) assert.equal(canEditPlaybook(member(role)), true, role);
    for (const role of ['POSITION_COACH', 'SCOUT', 'PLAYER']) assert.equal(canEditPlaybook(member(role)), false, role);
    assert.equal(canEditPlaybook(member('HEAD_COACH', 'SUSPENDED')), false);
    assert.equal(canEditPlaybook(member('HEAD_COACH', 'INVITED')), false);
    assert.equal(canEditPlaybook(null), false);
    assert.equal(canEditPlaybook(undefined), false);
    const server = API.match(/PLAYBOOK_STUDIO_WRITE_ROLES[^=]*=\s*\[([^\]]*)\]/)![1];
    assert.deepEqual([...server.matchAll(/'(\w+)'/g)].map((m) => m[1]), [...PLAYBOOK_WRITE_ROLES]);
  });

  await t.test('the play library keeps the cards and drops create, open, copy, archive, import and install buttons', () => {
    const editable = library(false);
    for (const label of ['Nova jogada', 'Abrir', 'Duplicar', 'Arquivar', 'Importar antigas', 'Adicionar ao install']) assert.match(editable, new RegExp(label), label);
    const readOnly = library(true);
    assert.match(readOnly, /Jogada Teste/, 'the play is still listed');
    assert.match(readOnly, /Somente leitura/);
    for (const label of ['Nova jogada', 'Abrir', 'Duplicar', 'Arquivar', 'Importar antigas', 'Adicionar ao install', 'Criar primeira jogada']) assert.doesNotMatch(readOnly, new RegExp(`>[^<]*${label}`), label);
    assert.doesNotMatch(library(true, []), /Criar primeira jogada/);
  });

  await t.test('the install builder lists installs but offers no way to create or change one', () => {
    const view = (readOnly: boolean, installs: PlayInstall[]) => render(React.createElement(InstallBuilder, { teamId: 't1', diagrams: [diagram], installs, onSave: async (i: PlayInstall) => i, readOnly }));
    assert.match(view(false, []), /Criar install/);
    assert.match(view(false, [install]), /Novo install/);
    const readOnly = view(true, [install]);
    assert.match(readOnly, /Install A/);
    assert.match(readOnly, /Somente leitura/);
    assert.doesNotMatch(readOnly, /Novo install/);
    assert.doesNotMatch(view(true, []), /Criar install/);
  });

  await t.test('the studio passes the role to both sections and the message is translated', () => {
    assert.match(STUDIO, /const readOnly = !canEditPlaybook\(activeMembership\)/);
    assert.equal((STUDIO.match(/readOnly=\{readOnly\}/g) || []).length, 2);
    const en = render(React.createElement(PlayLibrary, { diagrams: [], unit: 'OFFENSE', query: '', onQueryChange: noop, onCreate: noop, onEdit: noop, onArchive: noop, onDuplicate: noop, readOnly: true }));
    assert.match(en, /Somente leitura/);
    const english = renderToStaticMarkup(React.createElement(LocaleProvider, { fixedInitialLocale: 'en-US', children: React.createElement(PlayLibrary, { diagrams: [], unit: 'OFFENSE', query: '', onQueryChange: noop, onCreate: noop, onEdit: noop, onArchive: noop, onDuplicate: noop, readOnly: true }) }));
    assert.match(english, /Read-only: only the head coach and the coordinator edit the playbook\./);
  });
});
