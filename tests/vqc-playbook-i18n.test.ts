import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fill, translate } from '../shared/i18n';
import { playbookSourcePairs } from '../shared/i18nPlaybook';

const FILES = [
  '../src/pages/PlaybookStudio.tsx',
  '../src/components/playbook/PlayLibrary.tsx',
  '../src/components/playbook/InstallBuilder.tsx',
  '../src/components/playbook/LegacyPlayImportDialog.tsx',
  '../src/pages/TeamAccess.tsx',
  '../src/pages/TeamSettings.tsx',
  '../src/components/playbook/PlayDiagramEditor.tsx',
  '../src/components/FormationCounterCardView.tsx',
  '../src/components/copilot/CoachCopilotDrawer.tsx'
];
// Messages produced by legacyPlayImport.ts and the studio unit labels are translated at the call site with a non-literal argument.
const TRANSLATED_BY_VARIABLE = [
  'O arquivo legado não contém uma lista de jogadas.', 'Não foi possível ler o arquivo de jogadas antigas.',
  'Ataque', 'Defesa', 'Special teams',
  // editor: labels held in constants or tuples and translated with a variable at render time
  'Não informado', 'College · 40 ft entre hashes', 'NFL · 18 ft 6 in entre hashes', 'High School · 53 ft 4 in entre hashes',
  'Árvore de rotas', 'Quebras duplas', 'Rota', 'Movimento', 'Bloqueio', 'Contínuo', 'Tracejado', 'Zigue-zague', 'Seta', 'Nenhum',
  // Copilot drawer: server note and file-reader errors are rendered through tr(variable)
  'Candidatos de visão computacional enviados pelo cliente: proveniência declarada e não verificada pelo servidor; nunca alteram estatísticas ou tendências.',
  'Arquivo grande demais para candidatos CV.', 'O arquivo não é um JSON válido.', 'Esperado uma lista de candidatos ou um objeto com "candidates".'
];
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('Playbook Studio / Installs / legacy import are localized (pt-BR source, en-US, es-MX)', async (t) => {
  await t.test('every pair is complete, unique and keeps the same placeholders in all three languages', () => {
    const seen = new Set<string>();
    for (const [pt, en, es] of playbookSourcePairs) {
      assert.ok(pt.trim() && en.trim() && es.trim(), `empty translation for "${pt}"`);
      assert.ok(!seen.has(pt), `duplicate source "${pt}"`);
      seen.add(pt);
      assert.deepEqual(placeholders(en), placeholders(pt), `placeholders differ (en) for "${pt}"`);
      assert.deepEqual(placeholders(es), placeholders(pt), `placeholders differ (es) for "${pt}"`);
    }
  });

  await t.test('translate returns Portuguese in pt-BR and the paired text in en-US and es-MX', () => {
    assert.equal(translate('pt-BR', 'Nova jogada'), 'Nova jogada');
    assert.equal(translate('en-US', 'Nova jogada'), 'New play');
    assert.equal(translate('es-MX', 'Nova jogada'), 'Nueva jugada');
    assert.equal(translate('en-US', 'Texto fora do catálogo'), 'Texto fora do catálogo');
  });

  await t.test('every literal passed to tr() in these screens has a catalog entry', () => {
    const catalog = new Set(playbookSourcePairs.map(([pt]) => pt));
    for (const file of FILES) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      for (const match of source.matchAll(/\btr\('((?:[^'\\]|\\.)*)'\)/g)) {
        const literal = match[1].replace(/\\'/g, "'");
        assert.ok(catalog.has(literal), `${file}: tr('${literal}') has no catalog entry`);
      }
    }
    for (const key of TRANSLATED_BY_VARIABLE) assert.ok(catalog.has(key), `missing catalog entry "${key}"`);
  });

  await t.test('fill substitutes placeholders and leaves unknown ones untouched', () => {
    assert.equal(fill('{unit} · revisão {revision}', { unit: 'OFFENSE', revision: 3 }), 'OFFENSE · revisão 3');
    assert.equal(fill('Olá {name} {other}', { name: 'Ana' }), 'Olá Ana {other}');
    assert.equal(fill(translate('en-US', 'Restaurar {name}'), { name: 'Trips' }), 'Restore Trips');
  });

  await t.test('no hard-coded Portuguese sentence is left in these screens outside tr()', () => {
    const accented = /[ãõçáéíóú][^<>{}\n]*[<`'"]/; // quick heuristic on JSX/text lines; comments and imports are skipped below
    for (const file of FILES) {
      const lines = readFileSync(new URL(file, import.meta.url), 'utf8').split('\n');
      lines.forEach((line, i) => {
        const code = line.trim();
        if (code.startsWith('//') || code.startsWith('*') || code.startsWith('import') || code.includes('tr(')) return;
        if (/(label: '|aria-label=|placeholder=|setError\(|setNotice\(|setMessage\()/.test(code) && accented.test(code) && !code.includes('tr(')) {
          assert.fail(`${file}:${i + 1} still has an untranslated Portuguese literal: ${code}`);
        }
      });
    }
  });
});
