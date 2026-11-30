import test from 'node:test';
import assert from 'node:assert/strict';
import { VQC_FOOTBALL_KNOWLEDGE_BASE } from '../server/prompts/footballKnowledgeBase';
import { PUBLIC_PLAYBOOK_SOURCES } from '../server/prompts/publicPlaybookReference';
import { TACKLE11_SOURCES, TACKLE11_REFERENCE_VERSION, VQC_TACKLE11_REFERENCE } from '../server/prompts/tackle11Reference';

test('11-player supplement is included through the existing agent knowledge path', () => {
  assert.ok(VQC_FOOTBALL_KNOWLEDGE_BASE.includes(VQC_TACKLE11_REFERENCE));
  assert.ok(TACKLE11_REFERENCE_VERSION);
  assert.match(VQC_FOOTBALL_KNOWLEDGE_BASE, /Pre-snap shell is not coverage/i);
  assert.match(VQC_TACKLE11_REFERENCE, /not universal/i);
  assert.match(VQC_TACKLE11_REFERENCE, /not a team's secret play call/i);
});
test('all new tackle references are distinct, traceable, and cited', () => {
  assert.equal(new Set(TACKLE11_SOURCES.map(s=>s.id)).size,TACKLE11_SOURCES.length);
  assert.equal(TACKLE11_SOURCES.length,12);
  assert.ok(PUBLIC_PLAYBOOK_SOURCES.length>=6);
  for (const s of TACKLE11_SOURCES) {
    assert.match(s.url,/^https:\/\//); assert.ok(s.title); assert.ok(s.scope);
    assert.ok(VQC_TACKLE11_REFERENCE.includes(s.id),`missing citation ${s.id}`);
    assert.doesNotMatch(s.scope,/flag|6v6|8v8/i);
  }
});
test('tree conventions, double-move evidence and defensive safety rules remain explicit', () => {
  assert.match(VQC_TACKLE11_REFERENCE,/numbers are FBU's convention only/i);
  assert.match(VQC_TACKLE11_REFERENCE,/SLUGGO \/ SLANT-AND-GO/);
  assert.match(VQC_TACKLE11_REFERENCE,/OUT-AND-UP/);
  assert.match(VQC_TACKLE11_REFERENCE,/both phases in chronological order/i);
  assert.match(VQC_TACKLE11_REFERENCE,/Shell is a pre-snap presentation, not proof/i);
  assert.match(VQC_TACKLE11_REFERENCE,/Count actual post-snap rushers/i);
});
