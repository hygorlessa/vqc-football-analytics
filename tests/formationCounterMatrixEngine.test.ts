import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { FormationCounterMatrixEngine } from '../server/analytics/formationCounterMatrixEngine';
import { computeBoxAdvantage } from '../server/analytics/boxAdvantage';
import { SnapMaster, TeamPlaybook, createUnanalyzedSnap } from '../server/types/football';
import { SEED_PLAYBOOKS } from './fixtures/demoSeedData';

describe('VQC Football Intelligence — Formation Counter-Matrix Engine Suite', () => {
  const basePlaybook: TeamPlaybook = SEED_PLAYBOOKS[0];

  function createMockSnap(overrides: Partial<SnapMaster>): SnapMaster {
    const base = createUnanalyzedSnap({
      snapId: `SNAP-${Math.random().toString(36).slice(2, 9)}`,
      gameId: 'GAME-MOCK',
      ownerId: 'coach_vqc',
      teamId: 'locomotiva_2026',
      opponent: 'Spartans',
      clipFile: 'clip_001.mp4',
      targetUnit: 'DEFENSE',
      quarter: 1,
      clock: '12:00',
      down: 1,
      distance: 10,
      hash: 'M',
      yardLine: 25
    });

    return {
      ...base,
      playType: 'RUN',
      runFamily: 'INSIDE ZONE',
      runConceptDetailed: 'Inside Zone Split',
      offensivePersonnel: '11P',
      formationFamily: 'TRIPS',
      formation: '11P Trips Right',
      backfield: 'SHOTGUN_OFFSET',
      strength: 'RIGHT',
      boxCount: 6,
      qcStatus: 'VALIDATED',
      auditVerified: true,
      useInAnalytics: 'YES',
      yardsGained: 4,
      ...overrides
    };
  }

  test('1. Zero-Fabrication Invariant: excludes unverified, excluded, or non-analytic snaps', () => {
    const validSnap1 = createMockSnap({ snapId: 'S-01', playType: 'RUN' });
    const validSnap2 = createMockSnap({ snapId: 'S-02', playType: 'PASS', passConcept: 'SMASH' });
    const unverifiedSnap = createMockSnap({ snapId: 'S-03', auditVerified: false });
    const excludedSnap = createMockSnap({ snapId: 'S-04', qcStatus: 'EXCLUDED' });
    const noAnalyticsSnap = createMockSnap({ snapId: 'S-05', useInAnalytics: 'NO' });
    const specialTeamsSnap = createMockSnap({ snapId: 'S-06', playType: 'SPECIAL_TEAMS' });

    const matrix = FormationCounterMatrixEngine.generateMatrix(
      [validSnap1, validSnap2, unverifiedSnap, excludedSnap, noAnalyticsSnap, specialTeamsSnap],
      basePlaybook
    );

    assert.equal(matrix.length, 1);
    const card = matrix[0];
    assert.equal(card.snapCount, 2);
    assert.deepEqual(card.supportingSnapIds.sort(), ['S-01', 'S-02'].sort());
  });

  test('2. Signature Clustering & Composite Keys', () => {
    const snapTripsR1 = createMockSnap({ formationFamily: 'TRIPS', strength: 'RIGHT' });
    const snapTripsR2 = createMockSnap({ formationFamily: 'TRIPS', strength: 'RIGHT' });
    const snapTripsR3 = createMockSnap({ formationFamily: 'TRIPS', strength: 'RIGHT' });

    const snapSpread1 = createMockSnap({
      formationFamily: 'SPREAD',
      offensivePersonnel: '10P',
      strength: 'LEFT',
      backfield: 'SHOTGUN'
    });
    const snapSpread2 = createMockSnap({
      formationFamily: 'SPREAD',
      offensivePersonnel: '10P',
      strength: 'LEFT',
      backfield: 'SHOTGUN'
    });
    const snapSpread3 = createMockSnap({
      formationFamily: 'SPREAD',
      offensivePersonnel: '10P',
      strength: 'LEFT',
      backfield: 'SHOTGUN'
    });

    const matrix = FormationCounterMatrixEngine.generateMatrix(
      [snapTripsR1, snapTripsR2, snapTripsR3, snapSpread1, snapSpread2, snapSpread3],
      basePlaybook
    );

    assert.equal(matrix.length, 2);
    const tripsCard = matrix.find((c) => c.formationFamily === 'TRIPS');
    const spreadCard = matrix.find((c) => c.formationFamily === 'SPREAD');

    assert.ok(tripsCard);
    assert.ok(spreadCard);
    assert.equal(tripsCard.snapCount, 3);
    assert.equal(spreadCard.snapCount, 3);
    assert.equal(tripsCard.frequencyPct, 50);
    assert.equal(spreadCard.frequencyPct, 50);
  });

  test('3. Hierarchical Rollup when Granular Sample Size N < 3', () => {
    const snapA1 = createMockSnap({ formationFamily: 'TRIPS', backfield: 'SHOTGUN_OFFSET', playType: 'RUN' });
    const snapA2 = createMockSnap({ formationFamily: 'TRIPS', backfield: 'SHOTGUN_OFFSET', playType: 'RUN' });
    const snapB1 = createMockSnap({ formationFamily: 'TRIPS', backfield: 'PISTOL', playType: 'PASS' });

    const matrix = FormationCounterMatrixEngine.generateMatrix(
      [snapA1, snapA2, snapB1],
      basePlaybook,
      { minGranularSampleSize: 3 }
    );

    assert.equal(matrix.length, 2);
    const clusterA = matrix.find((c) => c.backfield === 'SHOTGUN_OFFSET');
    assert.ok(clusterA);
    assert.equal(clusterA.snapCount, 2);
    assert.equal(clusterA.sampleSizeAlert, true);
    assert.equal(clusterA.runPassRatio.runPct, 67);
  });

  test('4. Hat-on-a-Hat Box Solver & High-Threat Run Alert on Light Box', () => {
    const snap1 = createMockSnap({ boxCount: 5, playType: 'RUN' });
    const snap2 = createMockSnap({ boxCount: 5, playType: 'RUN' });
    const snap3 = createMockSnap({ boxCount: 5, playType: 'RUN' });

    const matrix = FormationCounterMatrixEngine.generateMatrix([snap1, snap2, snap3], basePlaybook);
    assert.equal(matrix.length, 1);
    const card = matrix[0];

    assert.equal(card.boxAdvantageStatus, 'LIGHT_BOX');
    assert.equal(card.runPassRatio.runPct, 100);
    assert.ok(
      card.identifiedVulnerabilities.some((v) => v.includes('LIGHT BOX')),
      'Should generate LIGHT BOX alert'
    );
  });

  test('5. 8-Gap Box Advantage Module: computeBoxAdvantage math', () => {
    const result = computeBoxAdvantage({
      personnel: '12P',
      geometry: 'ACE',
      boxCount: 6,
      front: 'OVER',
      strength: 'RIGHT'
    });

    assert.equal(result.offenseBlockers, 7);
    assert.equal(result.defenseDefenders, 6);
    assert.equal(result.boxRatio, 1);
    assert.equal(result.status, 'LIGHT_BOX');
    assert.equal(result.gaps.length, 8);
  });

  test('6. Playbook Rule Resolution: exact rule vs fallback vs unassigned', () => {
    const tripsSnap = createMockSnap({ formationFamily: 'TRIPS', offensivePersonnel: '11P' });
    const tripsSnap2 = createMockSnap({ formationFamily: 'TRIPS', offensivePersonnel: '11P' });
    const tripsSnap3 = createMockSnap({ formationFamily: 'TRIPS', offensivePersonnel: '11P' });

    const matrixWithPb = FormationCounterMatrixEngine.generateMatrix(
      [tripsSnap, tripsSnap2, tripsSnap3],
      basePlaybook
    );
    assert.equal(matrixWithPb[0].checkedCoverage, '2-READ / PALMS');

    const matrixWithoutPb = FormationCounterMatrixEngine.generateMatrix(
      [tripsSnap, tripsSnap2, tripsSnap3],
      null
    );
    assert.equal(matrixWithoutPb[0].teamCallName, 'UNASSIGNED');
    assert.equal(matrixWithoutPb[0].checkedFront, 'UNKNOWN');
    assert.equal(matrixWithoutPb[0].checkedCoverage, 'UNKNOWN');
  });

  test('7. Scout Packet Generation', () => {
    const snap1 = createMockSnap({ playType: 'RUN', notes: 'Target RB #28 inside' });
    const snap2 = createMockSnap({ playType: 'PASS', notes: 'Target WR #11 deep curl' });
    const snap3 = createMockSnap({ playType: 'RUN' });

    const packet = FormationCounterMatrixEngine.generateScoutPacket(
      'locomotiva_2026',
      'Spartans',
      [snap1, snap2, snap3],
      basePlaybook
    );

    assert.equal(packet.teamId, 'locomotiva_2026');
    assert.equal(packet.opponent, 'Spartans');
    assert.equal(packet.totalAuditedSnaps, 3);
    assert.ok(packet.topFormations.length > 0);
    assert.ok(packet.keyPlayers.length > 0);
    assert.ok(packet.coachingNotes.length > 0);
  });
});
