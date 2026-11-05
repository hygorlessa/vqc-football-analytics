import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYardNumberReading, yardNumberReadingConfig, YardNumberRequestCalibrationSchema } from '../server/football/yardNumberReading';
import { summarizeNumberReading } from '../src/components/field/yardNumberLogic';

const reading = (value: number, x = 0.5) => ({ side: 'LEFT', vTrueYards: 0, value, votes: 2, otherVotes: 0, imagePoint: { x, y: 0.5 } });
const good = (overrides: Record<string, unknown> = {}) => ({
  notice: 'PROPOSALS ONLY',
  numeralsLocated: 4,
  readings: [reading(20), reading(30)],
  alongFieldScale: 1,
  lineSpacingYardsAsMarked: 10,
  lineSpacingYardsImpliedByNumerals: 10,
  sequence: { peak: 50, peakStep: 3, plateau: false, margin: 3, supportingLines: 3, contradictions: 0, status: 'VERIFIED', note: 'n' },
  ...overrides
});

test('a well-formed reading parses; malformed output fails closed', () => {
  assert.ok(parseYardNumberReading(good()));
  assert.ok(parseYardNumberReading(good({ readings: [], sequence: null })));
  assert.equal(parseYardNumberReading(good({ readings: [reading(35)] })), null);        // not a 10..50 numeral
  assert.equal(parseYardNumberReading(good({ readings: [reading(20, 1.5)] })), null);   // point outside the image
  assert.equal(parseYardNumberReading({ ...good(), notice: undefined }), null);
});

test('the reader is unavailable in production and without a configured python', () => {
  assert.equal(yardNumberReadingConfig({ NODE_ENV: 'production', VQC_PROPOSAL_PYTHON: process.execPath } as any), null);
  assert.equal(yardNumberReadingConfig({} as any), null);
  assert.equal(yardNumberReadingConfig({ VQC_PROPOSAL_PYTHON: 'python' } as any), null);   // must be absolute
});

test('only calibration geometry is accepted by the request schema', () => {
  const ok = {
    imagePoints: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }],
    lineSpacingYards: 10, fieldWidthYards: 53.33
  };
  assert.ok(YardNumberRequestCalibrationSchema.safeParse(ok).success);
  assert.ok(!YardNumberRequestCalibrationSchema.safeParse({ ...ok, extra: 1 }).success);
  assert.ok(!YardNumberRequestCalibrationSchema.safeParse({ ...ok, lineSpacingYards: 2 }).success);
});

test('summary: agreement, disagreement with the marked spacing, weak sequence and no reading', () => {
  const agree = summarizeNumberReading(parseYardNumberReading(good())!, 10);
  assert.equal(agree.level, 'info');
  assert.match(agree.text, /combina/);
  assert.match(agree.text, /nada foi salvo/);

  const off = summarizeNumberReading(parseYardNumberReading(good({ lineSpacingYardsImpliedByNumerals: 29.6 }))!, 5);
  assert.equal(off.level, 'warn');
  assert.match(off.text, /cerca de 30 jardas.*marcou 5/);
  assert.equal(off.suggestedSpacing, 30);
  assert.equal(agree.suggestedSpacing, null);

  const weak = summarizeNumberReading(parseYardNumberReading(good({ sequence: { peak: 30, peakStep: 0, plateau: true, supportingLines: 1, contradictions: 2, status: 'WEAK', note: 'n' } }))!, 10);
  assert.equal(weak.level, 'warn');
  assert.match(weak.text, /não use para ajustar/);
  assert.equal(weak.suggestedSpacing, null);   // a weak sequence never proposes a spacing, even if the spacing differs
  const weakDiffers = summarizeNumberReading(parseYardNumberReading(good({ lineSpacingYardsImpliedByNumerals: 30, sequence: { peak: 30, peakStep: 0, plateau: true, supportingLines: 1, contradictions: 2, status: 'WEAK', note: 'n' } }))!, 5);
  assert.equal(weakDiffers.suggestedSpacing, null);

  const none = summarizeNumberReading(parseYardNumberReading(good({ readings: [], sequence: null }))!, 10);
  assert.equal(none.level, 'warn');
  assert.match(none.text, /Não consegui ler/);
});
