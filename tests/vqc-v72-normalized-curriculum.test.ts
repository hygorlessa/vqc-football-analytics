import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeBigDataBowlPlay,
  normalizeVideoNetRow,
  sourceAllowsCapability,
} from '../server/curriculum/normalizedCurriculum';

describe('VQC 7.2 normalized external curriculum', () => {
  it('maps Big Data Bowl 3x1 geometry without converting it to 2x2', () => {
    const r = normalizeBigDataBowlPlay({ gameId: 1, playId: 2, receiverAlignment: '3x1', offenseFormation: 'SHOTGUN' });
    assert.equal(r.normalized.receiverDistribution, '3x1');
    assert.equal(r.sourceId, 'NFL_BDB_2025');
  });

  it('filters non-football VideoNet rows and preserves football action labels', () => {
    assert.equal(normalizeVideoNetRow({ domain: 'figure skating', action: 'double flip' }), null);
    const r = normalizeVideoNetRow({ domain: 'football', key: 'football#x#0#2', action: 'targeting', binary_neg: { question: 'Does this video contain a sweep?' } });
    assert.equal(r?.normalized.action, 'targeting');
    assert.equal(r?.sourceId, 'VIDEONET');
  });

  it('prevents Sports-1M from becoming tactical supervision', () => {
    assert.equal(sourceAllowsCapability('SPORTS_1M', 'BROAD_DOMAIN_RECOGNITION'), true);
    assert.equal(sourceAllowsCapability('SPORTS_1M', 'FORMATION_GEOMETRY'), false);
    assert.equal(sourceAllowsCapability('MUVY', 'COVERAGE'), false);
  });
});
