import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { calibrationProposalConfig, parseCalibrationProposal, ProposalLateralSchema, lateralArgs } from '../server/football/calibrationProposal';

test('the lateral reference sent to the broadcast proposal is a closed enum and becomes fixed command-line values', () => {
  assert.deepEqual(lateralArgs(undefined), []);
  assert.deepEqual(lateralArgs({ kind: 'HASH' }), ['--lateral-kind', 'HASH']);
  assert.deepEqual(lateralArgs({ kind: 'SIDE_HASH', sidelineAt: 'P23' }), ['--lateral-kind', 'SIDE_HASH', '--sideline-at', 'P23']);
  assert.deepEqual(lateralArgs({ kind: 'SIDE_HASH' }), ['--lateral-kind', 'SIDE_HASH', '--sideline-at', 'P14']);
  assert.ok(ProposalLateralSchema.safeParse({ kind: 'HASH' }).success);
  assert.ok(!ProposalLateralSchema.safeParse({ kind: 'HASH; rm -rf /' }).success);
  assert.ok(!ProposalLateralSchema.safeParse({ kind: 'HASH', sidelineAt: 'P99' }).success);
  assert.ok(!ProposalLateralSchema.safeParse({ kind: 'HASH', extra: 1 }).success);
});

const good = () => ({
  ok: true,
  notice: 'PROPOSAL ONLY',
  proposal: {
    imagePoints: [{ x: 0.2, y: 0.1 }, { x: 0.8, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }],
    pointOrder: 'P1..P4', intervalsBetweenLines: 7, lineSpacingYardsSuggestion: 35, spacingNote: 'n'
  },
  yardLines: [{ index: 0 }, { index: 1 }]
});

test('a well-formed proposal parses; a refusal parses without a proposal', () => {
  assert.ok(parseCalibrationProposal(good()));
  const refusal = parseCalibrationProposal({ ok: false, reason: 'fewer_than_2_yard_lines', notice: 'PROPOSAL ONLY' });
  assert.ok(refusal && refusal.ok === false);
});

test('malformed proposals fail closed', () => {
  const three = good(); three.proposal.imagePoints.pop();
  assert.equal(parseCalibrationProposal(three), null);
  const outside = good(); outside.proposal.imagePoints[0].x = 1.4;
  assert.equal(parseCalibrationProposal(outside), null);
  const noNotice = good() as any; delete noNotice.notice;
  assert.equal(parseCalibrationProposal(noNotice), null);
  const absurd = good(); absurd.proposal.lineSpacingYardsSuggestion = 5000;
  assert.equal(parseCalibrationProposal(absurd), null);
  assert.equal(parseCalibrationProposal({ ok: true }), null);
  assert.equal(parseCalibrationProposal('x'), null);
});

test('the runner is unavailable in production, without an absolute interpreter, or with a missing one', () => {
  const real = path.join(os.tmpdir(), 'vqc-fake-python.exe');
  fs.writeFileSync(real, '');
  try {
    assert.equal(calibrationProposalConfig({ NODE_ENV: 'production', VQC_PROPOSAL_PYTHON: real } as NodeJS.ProcessEnv), null);
    assert.equal(calibrationProposalConfig({ NODE_ENV: 'development' } as NodeJS.ProcessEnv), null);
    assert.equal(calibrationProposalConfig({ NODE_ENV: 'development', VQC_PROPOSAL_PYTHON: 'python' } as NodeJS.ProcessEnv), null);
    assert.equal(calibrationProposalConfig({ NODE_ENV: 'development', VQC_PROPOSAL_PYTHON: path.join(os.tmpdir(), 'nope.exe') } as NodeJS.ProcessEnv), null);
    const ok = calibrationProposalConfig({ NODE_ENV: 'development', VQC_PROPOSAL_PYTHON: real } as NodeJS.ProcessEnv);
    assert.ok(ok && ok.python === real && ok.script.endsWith('offline_field_calibration_proposal.py'));
  } finally {
    fs.rmSync(real, { force: true });
  }
});
