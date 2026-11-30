import test from 'node:test';
import assert from 'node:assert/strict';
import { VQC_FOOTBALL_KNOWLEDGE_BASE } from '../server/prompts/footballKnowledgeBase';
import { PUBLIC_PLAYBOOK_SOURCES, VQC_PUBLIC_PLAYBOOK_REFERENCE } from '../server/prompts/publicPlaybookReference';

test('supplement is injected into existing football knowledge without removing safeguards', () => {
  assert.ok(VQC_FOOTBALL_KNOWLEDGE_BASE.includes(VQC_PUBLIC_PLAYBOOK_REFERENCE));
  assert.match(VQC_FOOTBALL_KNOWLEDGE_BASE, /not opponent tendencies/i);
  assert.match(VQC_FOOTBALL_KNOWLEDGE_BASE, /current visual evidence/i);
  assert.match(VQC_FOOTBALL_KNOWLEDGE_BASE, /Pre-snap shell is not coverage/i);
});
test('sources are uniquely traceable with access and format metadata', () => {
  const ids = new Set(PUBLIC_PLAYBOOK_SOURCES.map(s => s.id));
  assert.equal(ids.size, PUBLIC_PLAYBOOK_SOURCES.length);
  for (const source of PUBLIC_PLAYBOOK_SOURCES) {
    assert.match(source.url, /^https:\/\//);
    assert.equal(source.access, 'PUBLIC_REFERENCE');
    assert.ok(source.format);
    assert.ok(source.rights);
    assert.ok(VQC_PUBLIC_PLAYBOOK_REFERENCE.includes(source.id));
  }
});
test('different game formats and motion are not promoted to automatic certainty', () => {
  assert.match(VQC_PUBLIC_PLAYBOOK_REFERENCE, /FLAG_5, USA_ROOKIE_TACKLE/);
  assert.match(VQC_PUBLIC_PLAYBOOK_REFERENCE, /do not treat their line counts/i);
  assert.match(VQC_PUBLIC_PLAYBOOK_REFERENCE, /do not label a fly\/jet sweep merely from motion/i);
  assert.match(VQC_PUBLIC_PLAYBOOK_REFERENCE, /do not infer them from a static picture/i);
});
