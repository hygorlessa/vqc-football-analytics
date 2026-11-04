import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parsePlayerProposal, playerProposalConfig } from '../server/football/playerProposal';

const good = () => ({
  ok: true,
  notice: 'PROPOSALS ONLY',
  boxes: [
    { x1: 0.1, y1: 0.1, x2: 0.12, y2: 0.2, score: 0.8, foot: { x: 0.11, y: 0.2 }, group: 0 },
    { x1: 0.3, y1: 0.1, x2: 0.32, y2: 0.2, score: 0.6, foot: { x: 0.31, y: 0.2 }, group: -1 }
  ],
  groups: [{ id: 0, label: 'claro', count: 1, meanRgb: [200, 200, 200] }]
});

test('a well-formed player proposal parses, including unknown-colour boxes', () => {
  const p = parsePlayerProposal(good());
  assert.ok(p && p.boxes.length === 2);
});

test('malformed player proposals fail closed', () => {
  const outside = good(); outside.boxes[0].foot.x = 1.5;
  assert.equal(parsePlayerProposal(outside), null);
  const badGroup = good(); badGroup.boxes[0].group = 2;
  assert.equal(parsePlayerProposal(badGroup), null);
  const noFoot = good() as any; delete noFoot.boxes[0].foot;
  assert.equal(parsePlayerProposal(noFoot), null);
  const badRgb = good(); badRgb.groups[0].meanRgb = [300, 0, 0];
  assert.equal(parsePlayerProposal(badRgb), null);
  const notOk = { ...good(), ok: false };
  assert.equal(parsePlayerProposal(notOk), null);
  assert.equal(parsePlayerProposal(null), null);
});

test('the player runner needs production off, absolute python and model paths and a 64-hex SHA-256', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-pp-'));
  const py = path.join(dir, 'python.exe');
  const model = path.join(dir, 'model.onnx');
  fs.writeFileSync(py, ''); fs.writeFileSync(model, '');
  const sha = 'a'.repeat(64);
  const env = (extra: Record<string, string>) => ({ NODE_ENV: 'development', VQC_PROPOSAL_PYTHON: py, VQC_PERSON_MODEL: model, VQC_PERSON_MODEL_SHA256: sha, ...extra }) as NodeJS.ProcessEnv;
  try {
    assert.ok(playerProposalConfig(env({})));
    assert.equal(playerProposalConfig(env({ NODE_ENV: 'production' })), null);
    assert.equal(playerProposalConfig(env({ VQC_PERSON_MODEL_SHA256: 'abc' })), null);
    assert.equal(playerProposalConfig(env({ VQC_PERSON_MODEL: 'model.onnx' })), null);
    assert.equal(playerProposalConfig(env({ VQC_PERSON_MODEL: path.join(dir, 'missing.onnx') })), null);
    assert.equal(playerProposalConfig({ NODE_ENV: 'development', VQC_PROPOSAL_PYTHON: py } as NodeJS.ProcessEnv), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
