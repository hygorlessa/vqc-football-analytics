import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTERNAL_CURRICULUM_VERSION,
  EXTERNAL_SOURCE_REGISTRY,
  VQC_BIG_DATA_BOWL_MEMORY,
  VQC_PLAYER_TRACKING_MEMORY,
  VQC_MUVY_MEMORY,
  VQC_VIDEONET_MEMORY,
  VQC_SPORTR_MEMORY,
  VQC_SPORTS1M_MEMORY,
} from '../server/prompts/externalFootballCurriculum';
import { FILM_TAGGER_SYSTEM_PROMPT } from '../server/prompts/filmTagger';
import { FORMATION_VERIFIER_SYSTEM_PROMPT } from '../server/prompts/formationVerifier';
import { TACTICAL_ANALYST_SYSTEM_PROMPT } from '../server/prompts/tacticalAnalyst';
import { QC_VALIDATOR_SYSTEM_PROMPT } from '../server/prompts/qcValidator';

 describe('VQC 7.2 external curriculum', () => {
  it('registers every requested external source', () => {
    assert.match(EXTERNAL_CURRICULUM_VERSION, /7\.2\.0/);
    const ids = new Set(EXTERNAL_SOURCE_REGISTRY.map((s) => s.id));
    for (const id of ['NFL_BDB_2025','FOOTBALL_PLAYER_TRACKING','MUVY','VIDEONET','SPORTR','SPORTS_1M']) {
      assert.ok(ids.has(id), `missing ${id}`);
    }
  });

  it('preserves numeric geometry as stronger than spread wording', () => {
    assert.match(VQC_BIG_DATA_BOWL_MEMORY, /3x1/);
    assert.match(FORMATION_VERIFIER_SYSTEM_PROMPT, /3x1 = TRIPS/);
  });

  it('injects player census, camera robustness, action discrimination and grounding', () => {
    assert.match(FILM_TAGGER_SYSTEM_PROMPT, /FOOTBALL PLAYER TRACKING DATASET MEMORY/);
    assert.match(FILM_TAGGER_SYSTEM_PROMPT, /MUVY MULTI-VIEW ROBUSTNESS MEMORY/);
    assert.match(FILM_TAGGER_SYSTEM_PROMPT, /VIDEONET ACTION-RECOGNITION MEMORY/);
    assert.match(QC_VALIDATOR_SYSTEM_PROMPT, /SPORTR EVIDENCE-GROUNDED REASONING MEMORY/);
    assert.match(TACTICAL_ANALYST_SYSTEM_PROMPT, /hard-negative/i);
  });

  it('keeps Sports-1M out of fine-grained tactical authority', () => {
    assert.match(VQC_SPORTS1M_MEMORY, /Do NOT use Sports-1M-style broad labels for scheme classification/);
  });

  it('documents scope boundaries for each external source', () => {
    assert.match(VQC_PLAYER_TRACKING_MEMORY, /does NOT itself provide modern tactical labels/);
    assert.match(VQC_MUVY_MEMORY, /does NOT itself authorize a Trips\/Coverage\/Run label/);
    assert.match(VQC_VIDEONET_MEMORY, /visual evidence outranks title\/transcript wording/);
    assert.match(VQC_SPORTR_MEMORY, /current-snap evidence/);
  });
});
