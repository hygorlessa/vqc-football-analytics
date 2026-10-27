import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {localeLabels, preferredLocale, resolveLocale, translate} from '../shared/i18n';
import {ExcelExportService} from '../server/exports/excelService';

test('i18n: only the exact approved three locales are accepted', () => {
  assert.deepEqual(Object.keys(localeLabels).sort(), ['en-US', 'es-MX', 'pt-BR'].sort());
  assert.equal(resolveLocale('pt-BR'), 'pt-BR');
  assert.equal(resolveLocale('es-MX'), 'es-MX');
  assert.equal(resolveLocale('pt-PT'), 'en-US');
  assert.equal(resolveLocale('fr-FR'), 'en-US');
  assert.equal(resolveLocale(['pt-BR']), 'en-US');
  assert.equal(preferredLocale('pt-PT'), 'pt-BR');
  assert.equal(preferredLocale('es-AR'), 'es-MX');
});

test('i18n: translates presentation but preserves football taxonomy and unknown keys', () => {
  assert.equal(translate('pt-BR', 'Games & Film'), 'Jogos e vídeos');
  assert.equal(translate('es-MX', 'Games & Film'), 'Partidos y videos');
  assert.equal(translate('en-US', 'Games & Film'), 'Games & Film');
  for (const technical of ['COVER 3 SKY', 'Trips', 'Nickel', 'Blitz', 'UNKNOWN', 'Down & Distance', '3x1', 'SNAPS_MASTER', 'snapId']) {
    assert.equal(translate('pt-BR', technical), technical);
    assert.equal(translate('es-MX', technical), technical);
  }
});

const emptyExport = {
  snaps: [], rawObservations: [], tacticalAnalyses: [], revisionLog: [],
  players: [], tendencies: [], vulnerabilities: [], stSnaps: []
};

function asWorkbook(bytes: Buffer): XLSX.WorkBook {
  return XLSX.read(bytes, {type: 'buffer'});
}

test('i18n: V4 schema remains stable, while readable metadata follows locale', () => {
  const original = asWorkbook(ExcelExportService.generateV4Workbook(emptyExport));
  const br = asWorkbook(ExcelExportService.generateV4Workbook(emptyExport, 'pt-BR'));
  const mx = asWorkbook(ExcelExportService.generateV4Workbook(emptyExport, 'es-MX'));
  assert.deepEqual(br.SheetNames, original.SheetNames);
  assert.deepEqual(mx.SheetNames, original.SheetNames);
  assert.equal(original.Sheets.DASHBOARD.A2.v, 'Total Snaps');
  assert.equal(br.Sheets.DASHBOARD.A2.v, 'Total de snaps');
  assert.equal(mx.Sheets.DASHBOARD.A2.v, 'Total de snaps');
  assert.equal(br.Sheets.README.A1.v, original.Sheets.README.A1.v);
  assert.equal(br.Sheets.README.A2.v, 'Sistema universal de scout VQC — exportação 4.0');
  assert.equal(mx.Sheets.README.A2.v, 'Sistema universal de scout VQC — exportación 4.0');
  const vocab = XLSX.utils.sheet_to_json<Record<string, unknown>>(br.Sheets.VOCAB);
  assert.ok(vocab.some(row => row.Allowed_Value === 'COVER 3 SKY'));
  assert.ok(vocab.some(row => row.Category === 'Ângulo de filmagem'));
});

test('i18n: V5 preserves canonical workbook sheet names and field codes', () => {
  const args = { ...emptyExport, ruleLibrary: [], engineConfig: {
    minComparableSample: 3, strongTendencySample: 6, candidateMinRate: 0.5,
    strongMinRate: 0.65, candidateMinLift: 1.2, strongMinLift: 1.35,
    topGamePlanPatterns: 5
  } } as unknown as Parameters<typeof ExcelExportService.generateV5Workbook>[0];
  const en = asWorkbook(ExcelExportService.generateV5Workbook(args));
  const es = asWorkbook(ExcelExportService.generateV5Workbook(args, 'es-MX'));
  assert.deepEqual(es.SheetNames, en.SheetNames);
  assert.equal(es.Sheets.DATA_DICTIONARY.A1.v, 'Table');
  assert.equal(es.Sheets.ENGINE_CONFIG.A2.v, 'minComparableSample');
  const configRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(es.Sheets.ENGINE_CONFIG);
  assert.ok(configRows.some(row => row.Description === 'Muestra mínima para evaluar patrón'));
});
