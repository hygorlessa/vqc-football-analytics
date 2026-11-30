import test from 'node:test';
import assert from 'node:assert/strict';
import { VQC_FOOTBALL_KNOWLEDGE_BASE } from '../server/prompts/footballKnowledgeBase';

test('the agent curriculum contains both public-playbook and tackle references', () => {
  assert.match(VQC_FOOTBALL_KNOWLEDGE_BASE, /PUBLIC COACHING PLAYBOOK REFERENCE/);
  assert.match(VQC_FOOTBALL_KNOWLEDGE_BASE, /SLUGGO \/ SLANT-AND-GO/);
  assert.match(VQC_FOOTBALL_KNOWLEDGE_BASE, /Pre-snap shell is not coverage/i);
});
