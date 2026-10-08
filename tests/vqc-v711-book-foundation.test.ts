import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUNDATIONAL_REFERENCE_VERSION,
  VQC_BOOK_FOUNDATION_CORE,
  VQC_BOOK_FORMATION_MEMORY,
  VQC_BOOK_SPECIAL_TEAMS_MEMORY,
} from '../server/prompts/footballFoundationalReference';
import { VQC_FOOTBALL_KNOWLEDGE_BASE } from '../server/prompts/footballKnowledgeBase';
import { FILM_TAGGER_SYSTEM_PROMPT } from '../server/prompts/filmTagger';
import { FORMATION_VERIFIER_SYSTEM_PROMPT } from '../server/prompts/formationVerifier';
import { TACTICAL_ANALYST_SYSTEM_PROMPT } from '../server/prompts/tacticalAnalyst';
import { QC_VALIDATOR_SYSTEM_PROMPT } from '../server/prompts/qcValidator';
import { SPECIAL_TEAMS_SYSTEM_PROMPT } from '../server/prompts/advanceScout';

describe('VQC 7.1.1 foundational football reference integration', () => {
  it('loads the attributed foundational reference layer', () => {
    assert.match(FOUNDATIONAL_REFERENCE_VERSION, /7\.1\.1/);
    assert.match(VQC_BOOK_FOUNDATION_CORE, /FOUNDATIONAL REFERENCE LAYER/);
    assert.match(VQC_BOOK_FORMATION_MEMORY, /Three to one side/);
  });

  it('keeps deterministic formation geometry above spread-style terminology', () => {
    assert.match(VQC_FOOTBALL_KNOWLEDGE_BASE, /3x1 or 1x3 at the snap = TRIPS/);
    assert.match(VQC_BOOK_FORMATION_MEMORY, /wide 3x1 is still Trips/);
    assert.match(FILM_TAGGER_SYSTEM_PROMPT, /A visible 3x1 alignment is TRIPS/);
    assert.match(FORMATION_VERIFIER_SYSTEM_PROMPT, /3x1 = TRIPS/);
  });

  it('injects foundation memory into all visual review stages', () => {
    assert.match(FILM_TAGGER_SYSTEM_PROMPT, /OFFENSIVE FILM-READ MEMORY/);
    assert.match(TACTICAL_ANALYST_SYSTEM_PROMPT, /DEFENSIVE FILM-READ MEMORY/);
    assert.match(QC_VALIDATOR_SYSTEM_PROMPT, /FOUNDATIONAL QC MEMORY/);
  });

  it('extends Special Teams without substituting benchmarks for measurements', () => {
    assert.match(VQC_BOOK_SPECIAL_TEAMS_MEMORY, /never substitute a benchmark/);
    assert.match(SPECIAL_TEAMS_SYSTEM_PROMPT, /SPECIAL TEAMS MEMORY/);
  });
});
