/**
 * Deterministic, synthetic-only VQC V4/V5 workbook fixtures.
 * Never load production data, GOLD or HOLDOUT for dependency regression checks.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ExcelExportService } from '../server/exports/excelService';
import type {
  EngineConfig, RawObservation, RevisionLogEntry, RuleLibraryEntry,
  SnapMaster, STSnapRecord, TacticalAnalysis, PlayerProfile,
  TendencyRecord, VulnerabilityRecord
} from '../server/types/football';

const output = process.argv[2];
if (!output) throw new Error('Expected temporary output directory');
mkdirSync(output, {recursive: true});

const snap = {
  snapId: 'SYN-001', gameId: 'SYN-GAME', clipFile: 'synthetic-only.mp4',
  opponent: 'SYNTHETIC ONLY', filmAngle: 'ALL-22 / SIDELINE',
  quarter: 2, down: 3, distance: 7, yardsGained: 12,
  qcStatus: 'VALIDATED', auditVerified: true,
  auditCompletionSource: 'COACH_VALIDATED_MANUAL',
  mediaProcessingStatus: 'MEDIA_READY', aiAnalysisStatus: 'AI_READY',
  coverage: 'COVER 3 SKY', resultType: 'FIRST_DOWN',
  finalConfidence: 'HIGH', updatedAt: '2026-01-01T00:00:00.000Z',
  classificationEvidence: {
    coverage: {
      value: 'COVER 3 SKY', confidence: 'HIGH',
      provenance: 'COACH_OVERRIDE', sourceObservationIds: ['SYN-OBS-01'],
      updatedAt: '2026-01-01T00:00:00.000Z'
    }
  }
} as unknown as SnapMaster;

const tendency = {
  tendencyId: 'SYN-TEND-01', unit: 'DEFENSE',
  primaryDimension: 'coverage', primaryValue: 'COVER 3 SKY',
  condition1: 'down', condition1Value: '3',
  condition2: 'distanceBucket', condition2Value: 'LONG',
  numeratorN: 2, denominatorN: 3, baselineN: 5, baselineTotal: 10,
  rate: 2/3, baselineRate: 0.5, lift: 4/3, score: 71,
  strength: 'TENDENCY CANDIDATE', actionable: 'YES',
  evidenceConfidence: 'HIGH', repeatable: true, contextStable: true,
  qcStatus: 'VALIDATED', scoutStatement: 'Synthetic sample, not a scouting claim',
  gamePlanImplication: 'Test only', primaryAttack: 'SYNTHETIC ATTACK',
  counter: 'SYNTHETIC COUNTER',
} as TendencyRecord;

const vulnerability = {
  vulnerabilityId: 'SYN-VULN-01', unit: 'DEFENSE',
  playerOrStructure: 'SYNTHETIC STRUCTURE', triggerContext: '3RD LONG',
  observedBehavior: 'SYNTHETIC BEHAVIOR', conflictCreated: 'NONE',
  sampleN: '2 / 3', frequency1to5: 2, confidence1to5: 4,
  inducibility1to5: 3, exploitability1to5: 3, vps: 12,
  priority: 'SECONDARY IDEA', inductionMethod: 'SYNTHETIC',
  primaryAttack: 'SYNTHETIC ATTACK', expectedDefensiveAnswer: 'SYNTHETIC ANSWER',
  counter: 'SYNTHETIC COUNTER', supportingTendencyIds: ['SYN-TEND-01'],
  supportingSnapIds: ['SYN-001'], qcStatus: 'VALIDATED'
} as VulnerabilityRecord;

const core = {
  snaps: [snap],
  rawObservations: [{
    observationId:'SYN-OBS-01', snapId: 'SYN-001',
    notes: '=SUM(1,1)', observation: 'Synthetic input; must remain text'
  } as unknown as RawObservation],
  tacticalAnalyses: [{analysisId:'SYN-ANALYSIS', snapId:'SYN-001', confidence:'HIGH'} as unknown as TacticalAnalysis],
  revisionLog: [{revisionId:'SYN-REV', snapId:'SYN-001', reason:'Synthetic regression'} as unknown as RevisionLogEntry],
  players: [{playerId:'SYN-PLAYER', jerseyNumber: 7, unit:'DEFENSE'} as unknown as PlayerProfile],
  tendencies: [tendency],
  vulnerabilities: [vulnerability],
  stSnaps: [{stRecordId:'SYN-ST', snapId:'SYN-001', stType:'PUNT', result:'SYNTHETIC', confidence:'HIGH', qcStatus:'VALIDATED'} as STSnapRecord]
};

const engineConfig = {
  minComparableSample: 3, strongTendencySample: 6,
  candidateMinRate: 0.5, strongMinRate: 0.65,
  candidateMinLift: 1.2, strongMinLift: 1.35,
  topGamePlanPatterns: 15,
  geminiFastModel: 'synthetic', geminiDeepModel: 'synthetic', geminiVideoModel: 'synthetic'
} as EngineConfig;

const v4 = ExcelExportService.generateV4Workbook(core);
const v5 = ExcelExportService.generateV5Workbook({
  ...core, engineConfig,
  ruleLibrary: [{ruleId:'SYN-RULE', category:'synthetic', description:'Synthetic regression'} as unknown as RuleLibraryEntry]
});
for (const [name, bytes] of [['v4', v4], ['v5', v5]] as const) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1000) throw new Error(name+' not a valid buffer');
  writeFileSync(path.join(output, name+'.xlsx'), bytes);
  console.log('VQC_XLSX_GENERATED '+name+' bytes='+bytes.length);
}
