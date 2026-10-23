import * as XLSX from 'xlsx';
import {
  SnapMaster,
  RawObservation,
  TacticalAnalysis,
  RevisionLogEntry,
  PlayerProfile,
  TendencyRecord,
  VulnerabilityRecord,
  STSnapRecord,
  EngineConfig,
  RuleLibraryEntry,
  buildClassificationEvidenceMap,
  getFieldConfidence
} from '../types/football';

export class ExcelExportService {
  /**
   * Flatten SnapMaster for Excel export so nested objects do not serialize as [object Object]
   * and field-level confidences are exposed directly.
   */
  public static flattenSnapRow(s: SnapMaster): Record<string, any> {
    const {
      extractedFrames,
      classificationEvidence,
      aiLineage,
      aiLineageHistory,
      visualEvidenceLineage,
      mediaError,
      extractedFrameTimestamps,
      ...rest
    } = s;

    const primaryLineage =
      aiLineage?.TACTICAL_ANALYST || aiLineage?.FILM_TAGGER || aiLineage?.QC_VALIDATOR;
    const visLineage = visualEvidenceLineage || primaryLineage?.visualEvidence;

    return {
      ...rest,
      mediaProcessingStatus: s.mediaProcessingStatus || 'UNKNOWN',
      aiAnalysisStatus: s.aiAnalysisStatus || 'UNKNOWN',
      auditVerified: Boolean(s.auditVerified),
      auditCompletionSource: s.auditCompletionSource || 'INCOMPLETE',
      evidenceVersion: s.evidenceVersion || 1,
      extractedFrameCount: extractedFrames?.length ?? 0,
      extractedFrameTimestamps: (extractedFrameTimestamps || []).join(', '),
      offensivePersonnelConfidence: getFieldConfidence(s, 'offensivePersonnel'),
      formationConfidence: getFieldConfidence(s, 'formation'),
      motionConfidence: getFieldConfidence(s, 'motion'),
      playTypeConfidence: getFieldConfidence(s, 'playType'),
      runConceptConfidence: getFieldConfidence(s, 'runFamily'),
      passConceptConfidence: getFieldConfidence(s, 'passConcept'),
      protectionConfidence: getFieldConfidence(s, 'protection'),
      defensivePersonnelConfidence: getFieldConfidence(s, 'defensivePersonnel'),
      frontConfidence: getFieldConfidence(s, 'front'),
      shellConfidence: getFieldConfidence(s, 'shellPre'),
      coverageConfidence: getFieldConfidence(s, 'coverage'),
      pressureConfidence: getFieldConfidence(s, 'pressureType'),
      resultConfidence: getFieldConfidence(s, 'resultType'),
      breakdownConfidence: getFieldConfidence(s, 'breakdownType'),
      aiModelId: primaryLineage?.modelName || '',
      aiPromptVersion: primaryLineage?.promptVersion || '',
      mediaWindowKey: visLineage?.mediaWindowKey || '',
      mediaErrorStage: mediaError?.failedStage || '',
      mediaErrorCode: mediaError?.errorCode || ''
    };
  }

  /**
   * Build rows for the supplemental FIELD_CONFIDENCE sheet across all 15 dimensions.
   */
  public static buildFieldConfidenceRows(snaps: SnapMaster[]): Record<string, any>[] {
    const rows: Record<string, any>[] = [];
    for (const s of snaps) {
      const evMap = s.classificationEvidence || buildClassificationEvidenceMap(s);
      for (const [dimension, ev] of Object.entries(evMap)) {
        rows.push({
          Snap_ID: s.snapId,
          Game_ID: s.gameId,
          Opponent: s.opponent,
          Film_Angle: s.filmAngle,
          Dimension: dimension,
          Value: ev.value,
          Field_Confidence: ev.confidence,
          Provenance: ev.provenance,
          Source_Observation_IDs: (ev.sourceObservationIds || []).join(', '),
          QC_Status: s.qcStatus,
          Updated_At: ev.updatedAt || s.updatedAt
        });
      }
    }
    return rows;
  }

  private static buildHonestDashboardKpis(data: {
    snaps: SnapMaster[];
    tendencies: TendencyRecord[];
    vulnerabilities: VulnerabilityRecord[];
  }): Array<{ Metric: string; Value: number }> {
    const isFailed = (s: SnapMaster) =>
      s.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED' ||
      s.mediaProcessingStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER' ||
      s.frameExtractionStatus === 'FAILED' ||
      s.aiAnalysisStatus === 'AI_FAILED' ||
      s.qcStatus === 'FAILED';

    const isTerminalStatus = (s: SnapMaster) =>
      !isFailed(s) &&
      (s.qcStatus === 'VALIDATED' ||
        s.qcStatus === 'RECLASSIFIED' ||
        s.qcStatus === 'LIMITED' ||
        s.qcStatus === 'CONTESTED' ||
        s.qcStatus === 'EXCLUDED');

    const isAiEvidenceVerified = (s: SnapMaster) =>
      isTerminalStatus(s) &&
      s.auditCompletionSource !== 'COACH_VALIDATED_MANUAL' &&
      s.auditCompletionSource !== 'LEGACY_UNVERIFIED' &&
      s.auditVerified !== false &&
      s.isInconsistent !== true;

    const terminalQcCount = data.snaps.filter(isTerminalStatus).length;
    const aiVerifiedCount = data.snaps.filter(isAiEvidenceVerified).length;
    const coachManualCount = data.snaps.filter(
      (s) => !isFailed(s) && s.auditCompletionSource === 'COACH_VALIDATED_MANUAL'
    ).length;
    const legacyUnverifiedCount = data.snaps.filter(
      (s) => !isFailed(s) && s.auditCompletionSource === 'LEGACY_UNVERIFIED'
    ).length;
    const failedCount = data.snaps.filter(isFailed).length;
    const pendingCount = Math.max(0, data.snaps.length - aiVerifiedCount - failedCount);

    return [
      { Metric: 'Total Snaps', Value: data.snaps.length },
      { Metric: 'Audited Snaps (All Terminal Outcomes)', Value: aiVerifiedCount },
      { Metric: 'AI Evidence-Verified Snaps', Value: aiVerifiedCount },
      { Metric: 'Terminal QC Snaps', Value: terminalQcCount },
      { Metric: 'Coach Manual Overrides', Value: coachManualCount },
      { Metric: 'Legacy Unverified Snaps', Value: legacyUnverifiedCount },
      {
        Metric: 'Full-Weight Validated Snaps (VALIDATED / RECLASSIFIED)',
        Value: data.snaps.filter(
          (s) =>
            isAiEvidenceVerified(s) &&
            (s.qcStatus === 'VALIDATED' || s.qcStatus === 'RECLASSIFIED')
        ).length
      },
      {
        Metric: 'Limited Snaps (0.5 Weight)',
        Value: data.snaps.filter((s) => isAiEvidenceVerified(s) && s.qcStatus === 'LIMITED').length
      },
      {
        Metric: 'Contested Snaps (0.0 Weight)',
        Value: data.snaps.filter((s) => isAiEvidenceVerified(s) && s.qcStatus === 'CONTESTED').length
      },
      {
        Metric: 'Excluded Snaps',
        Value: data.snaps.filter((s) => isAiEvidenceVerified(s) && s.qcStatus === 'EXCLUDED').length
      },
      { Metric: 'Pending QC Snaps', Value: pendingCount },
      { Metric: 'Failed Snaps', Value: failedCount },
      {
        Metric: 'Strong Tendencies',
        Value: data.tendencies.filter((t) => t.strength === 'STRONG TENDENCY').length
      },
      {
        Metric: 'Actionable Tendencies',
        Value: data.tendencies.filter((t) => t.actionable === 'YES').length
      },
      {
        Metric: 'Primary Game Plan Targets (VPS 17-20)',
        Value: data.vulnerabilities.filter((v) => v.priority === 'PRIMARY GAME PLAN TARGET').length
      },
      {
        Metric: 'Provisional VPS Candidates',
        Value: data.vulnerabilities.filter((v) => v.priority === 'PROVISIONAL VPS').length
      }
    ];
  }

  /**
   * Build V4 Universal Scout Schema workbook (12 canonical sheets)
   */
  public static generateV4Workbook(data: {
    snaps: SnapMaster[];
    rawObservations: RawObservation[];
    tacticalAnalyses: TacticalAnalysis[];
    revisionLog: RevisionLogEntry[];
    players: PlayerProfile[];
    tendencies: TendencyRecord[];
    vulnerabilities: VulnerabilityRecord[];
    stSnaps: STSnapRecord[];
  }): Buffer {
    const wb = XLSX.utils.book_new();

    // 1. VOCAB Sheet
    const vocabData = [
      { Category: 'Film Angle', Allowed_Value: 'ALL-22 / SIDELINE', Description: 'Full field view showing 22 players', Sort_Order: 1 },
      { Category: 'Film Angle', Allowed_Value: 'ENDZONE', Description: 'High endzone angle focused on line of scrimmage', Sort_Order: 2 },
      { Category: 'Film Angle', Allowed_Value: 'BROADCAST', Description: 'Television broadcast copy with pan/zoom', Sort_Order: 3 },
      { Category: 'Confidence', Allowed_Value: 'CONFIRMED', Description: '100% visible, unambiguous proof', Sort_Order: 1 },
      { Category: 'Confidence', Allowed_Value: 'HIGH', Description: 'Clear evidence with standard keys', Sort_Order: 2 },
      { Category: 'Confidence', Allowed_Value: 'MEDIUM', Description: 'Plausible interpretation, minor limitation', Sort_Order: 3 },
      { Category: 'Confidence', Allowed_Value: 'LOW', Description: 'Severe camera angle or obstructed view', Sort_Order: 4 },
      { Category: 'Confidence', Allowed_Value: 'UNKNOWN', Description: 'Insufficient evidence to classify', Sort_Order: 5 },
      { Category: 'Offensive Personnel', Allowed_Value: '11P', Description: '1 RB, 1 TE, 3 WR', Sort_Order: 1 },
      { Category: 'Offensive Personnel', Allowed_Value: '12P', Description: '1 RB, 2 TE, 2 WR', Sort_Order: 2 },
      { Category: 'Offensive Personnel', Allowed_Value: '21P', Description: '2 RB, 1 TE, 2 WR', Sort_Order: 3 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 0', Description: 'Zero safety man-to-man blitz', Sort_Order: 1 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 1', Description: 'MOFC man with post safety', Sort_Order: 2 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 2', Description: 'Two-high split safety zone', Sort_Order: 3 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 3 SKY', Description: 'Safety rolls to curl-flat', Sort_Order: 4 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 4 QUARTERS', Description: 'Four-deep match quarters', Sort_Order: 5 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 6 / QQH', Description: 'Split field: Quarters to field, Half to boundary', Sort_Order: 6 }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(vocabData), 'VOCAB');

    // 2. README Sheet
    const readmeData = [
      { Title: 'VQC Universal Scout System - Version 4.0 Export', Notes: 'Strict Evidence Discipline Architecture' },
      { Title: 'Evidence Hierarchy', Notes: 'EVIDENCE → INTERPRETATION → VALIDATION → DATA → TENDENCY → VULNERABILITY → GAME PLAN' },
      { Title: 'Identifiable Denominators', Notes: 'UNKNOWN calls are never counted against coverage denominators.' },
      { Title: 'Quality Control', Notes: 'Every conclusion includes confidence score and traceable observations.' }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(readmeData), 'README');

    // 3. SNAPS_MASTER Sheet
    const flattenedSnaps = data.snaps.map((s) => ExcelExportService.flattenSnapRow(s));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(flattenedSnaps), 'SNAPS_MASTER');

    const snapById = new Map(data.snaps.map((s) => [s.snapId, s]));

    // 4. RAW_OBSERVATIONS Sheet (explicitly identify stale/historical evidence vs active)
    const formattedObs = data.rawObservations.map((o) => {
      const snap = snapById.get(o.snapId);
      const isStale =
        !snap ||
        (typeof o.evidenceVersion === 'number' &&
          typeof snap.evidenceVersion === 'number' &&
          o.evidenceVersion !== snap.evidenceVersion);
      return {
        ...o,
        Evidence_Status: isStale
          ? 'SUPERSEDED_HISTORICAL'
          : snap?.auditVerified
          ? 'ACTIVE_VERIFIED'
          : 'PENDING_REVIEW'
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formattedObs), 'RAW_OBSERVATIONS');

    // 5. TACTICAL_ANALYSIS Sheet (explicitly identify stale/historical evidence vs active)
    const formattedTac = data.tacticalAnalyses.map((t) => {
      const snap = snapById.get(t.snapId);
      const isStale =
        !snap ||
        (typeof t.evidenceVersion === 'number' &&
          typeof snap.evidenceVersion === 'number' &&
          t.evidenceVersion !== snap.evidenceVersion);
      return {
        ...t,
        Evidence_Status: isStale
          ? 'SUPERSEDED_HISTORICAL'
          : snap?.auditVerified
          ? 'ACTIVE_VERIFIED'
          : 'PENDING_REVIEW'
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formattedTac), 'TACTICAL_ANALYSIS');

    // 6. REVISION_LOG Sheet
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.revisionLog), 'REVISION_LOG');

    // 7. PLAYERS Sheet
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.players), 'PLAYERS');

    // 8. TENDENCIES Sheet
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.tendencies), 'TENDENCIES');

    // 9. VULNERABILITIES Sheet
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.vulnerabilities), 'VULNERABILITIES');

    // 10. ST_SNAPS Sheet
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.stSnaps), 'ST_SNAPS');

    // 11. DATA_DICTIONARY Sheet
    const dictData = [
      { Table: 'SNAPS_MASTER', Field: 'Snap_ID', Type: 'String', Required: 'Yes', Description: 'Unique snap key (e.g. GT-S001)' },
      { Table: 'SNAPS_MASTER', Field: 'Down_Bucket', Type: 'Enum', Required: 'Yes', Description: '1ST, 2ND, 3RD, 4TH' },
      { Table: 'SNAPS_MASTER', Field: 'Coverage', Type: 'Enum', Required: 'Yes', Description: 'Canonical coverage call' },
      { Table: 'SNAPS_MASTER', Field: 'Final_Confidence', Type: 'Enum', Required: 'Yes', Description: 'CONFIRMED, HIGH, MEDIUM, LOW, UNKNOWN' },
      { Table: 'SNAPS_MASTER', Field: 'Use_In_Analytics', Type: 'Enum', Required: 'Yes', Description: 'YES (1.0), LIMITED (0.5), NO (0.0)' }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dictData), 'DATA_DICTIONARY');

    // 12. DASHBOARD Sheet (P0-EXP-02: Separate Total Snaps, Audited Snaps, and Full-Weight Validated Snaps)
    const dashboardKpis = ExcelExportService.buildHonestDashboardKpis(data);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dashboardKpis), 'DASHBOARD');

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  /**
   * Build V5 Automated Tendency & Game Plan Engine workbook (17 canonical sheets + supplemental FIELD_CONFIDENCE sheet)
   */
  public static generateV5Workbook(data: {
    snaps: SnapMaster[];
    rawObservations: RawObservation[];
    tacticalAnalyses: TacticalAnalysis[];
    revisionLog: RevisionLogEntry[];
    players: PlayerProfile[];
    tendencies: TendencyRecord[];
    vulnerabilities: VulnerabilityRecord[];
    stSnaps: STSnapRecord[];
    engineConfig: EngineConfig;
    ruleLibrary: RuleLibraryEntry[];
  }): Buffer {
    const wb = XLSX.utils.book_new();

    // 1-12 same as V4
    const vocabData = [
      { Category: 'Film Angle', Allowed_Value: 'ALL-22 / SIDELINE', Description: 'Full field view showing 22 players', Sort_Order: 1 },
      { Category: 'Film Angle', Allowed_Value: 'ENDZONE', Description: 'High endzone angle focused on line of scrimmage', Sort_Order: 2 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 3 SKY', Description: 'Safety rolls to curl-flat', Sort_Order: 4 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 4 QUARTERS', Description: 'Four-deep match quarters', Sort_Order: 5 },
      { Category: 'Coverage Call', Allowed_Value: 'COVER 6 / QQH', Description: 'Split field: Quarters to field, Half to boundary', Sort_Order: 6 }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(vocabData), 'VOCAB');

    const readmeData = [
      { Title: 'VQC Automated Tendency & Game Plan Engine - V5.0', Notes: 'Fully automated conditional rate, lift, and VPS engine' },
      { Title: 'V5 Pattern Score', Notes: 'MIN(100, MIN(40, Comparable_N * 5) + MIN(35, Rate * 50) + MIN(25, MAX(0, (Lift-1)*50)))' },
      { Title: 'VPS Score', Notes: 'Frequency (1-5) + Confidence (1-5) + Inducibility (1-5) + Exploitability (1-5) = 20 max' }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(readmeData), 'README');

    const flattenedSnaps = data.snaps.map((s) => ExcelExportService.flattenSnapRow(s));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(flattenedSnaps), 'SNAPS_MASTER');

    const snapById = new Map(data.snaps.map((s) => [s.snapId, s]));

    const formattedObs = data.rawObservations.map((o) => {
      const snap = snapById.get(o.snapId);
      const isStale =
        !snap ||
        (typeof o.evidenceVersion === 'number' &&
          typeof snap.evidenceVersion === 'number' &&
          o.evidenceVersion !== snap.evidenceVersion);
      return {
        ...o,
        Evidence_Status: isStale
          ? 'SUPERSEDED_HISTORICAL'
          : snap?.auditVerified
          ? 'ACTIVE_VERIFIED'
          : 'PENDING_REVIEW'
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formattedObs), 'RAW_OBSERVATIONS');

    const formattedTac = data.tacticalAnalyses.map((t) => {
      const snap = snapById.get(t.snapId);
      const isStale =
        !snap ||
        (typeof t.evidenceVersion === 'number' &&
          typeof snap.evidenceVersion === 'number' &&
          t.evidenceVersion !== snap.evidenceVersion);
      return {
        ...t,
        Evidence_Status: isStale
          ? 'SUPERSEDED_HISTORICAL'
          : snap?.auditVerified
          ? 'ACTIVE_VERIFIED'
          : 'PENDING_REVIEW'
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formattedTac), 'TACTICAL_ANALYSIS');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.revisionLog), 'REVISION_LOG');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.players), 'PLAYERS');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.tendencies), 'TENDENCIES');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.vulnerabilities), 'VULNERABILITIES');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.stSnaps), 'ST_SNAPS');

    const dictData = [
      { Table: 'AUTO_TENDENCY_ENGINE', Field: 'Lift', Type: 'Decimal', Required: 'Yes', Description: 'Conditional Rate / Baseline Rate' },
      { Table: 'AUTO_TENDENCY_ENGINE', Field: 'Score', Type: 'Integer', Required: 'Yes', Description: 'V5 Pattern Score (0-100)' },
      { Table: 'AUTO_GAME_PLAN', Field: 'VPS', Type: 'Integer', Required: 'Yes', Description: 'Vulnerability Priority Score (0-20)' },
      { Table: 'FIELD_CONFIDENCE', Field: 'Field_Confidence', Type: 'Enum', Required: 'Yes', Description: 'Independent 15-dimension confidence' }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dictData), 'DATA_DICTIONARY');

    const dashboardKpis = ExcelExportService.buildHonestDashboardKpis(data);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dashboardKpis), 'DASHBOARD');

    // 13. ENGINE_CONFIG Sheet
    const configRows = [
      { Parameter: 'minComparableSample', Value: data.engineConfig.minComparableSample, Description: 'Minimum sample to evaluate pattern' },
      { Parameter: 'strongTendencySample', Value: data.engineConfig.strongTendencySample, Description: 'Sample required for Strong Tendency' },
      { Parameter: 'candidateMinRate', Value: data.engineConfig.candidateMinRate, Description: 'Minimum rate for Candidate' },
      { Parameter: 'strongMinRate', Value: data.engineConfig.strongMinRate, Description: 'Minimum rate for Strong' },
      { Parameter: 'candidateMinLift', Value: data.engineConfig.candidateMinLift, Description: 'Minimum lift for Candidate' },
      { Parameter: 'strongMinLift', Value: data.engineConfig.strongMinLift, Description: 'Minimum lift for Strong' },
      { Parameter: 'topGamePlanPatterns', Value: data.engineConfig.topGamePlanPatterns, Description: 'Top patterns displayed on Game Plan' }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(configRows), 'ENGINE_CONFIG');

    // 14. RULE_LIBRARY Sheet
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.ruleLibrary), 'RULE_LIBRARY');

    // 15. AUTO_TENDENCY_ENGINE Sheet
    const autoTendencyRows = data.tendencies.map((t) => ({
      Pattern_ID: t.tendencyId,
      Pattern_Type: t.primaryDimension,
      Condition_1: t.condition1,
      Condition_1_Value: t.condition1Value,
      Condition_2: t.condition2,
      Condition_2_Value: t.condition2Value,
      Outcome_Field: t.primaryDimension,
      Outcome_Value: t.primaryValue,
      Comparable_N: t.denominatorN,
      Matching_N: t.numeratorN,
      Raw_Comparable_N: t.rawDenominatorN ?? t.denominatorN,
      Raw_Matching_N: t.rawNumeratorN ?? t.numeratorN,
      Rate: t.rate,
      Baseline_N: t.baselineN,
      Baseline_Total: t.baselineTotal,
      Baseline_Rate: t.baselineRate,
      Lift: t.lift,
      Score: t.score,
      Strength: t.strength,
      Actionable: t.actionable,
      Evidence_Confidence: t.evidenceConfidence,
      Context_Stable: t.contextStable ? 'YES' : 'NO',
      Defensive_Behavior: t.gamePlanImplication,
      Primary_Attack: t.primaryAttack,
      Counter: t.counter,
      Scout_Statement: t.scoutStatement
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(autoTendencyRows), 'AUTO_TENDENCY_ENGINE');

    // 16. CUSTOM_PATTERN_LAB Sheet (P0-EXP-03: Never emit hardcoded fictional rows; derive from real computed tendencies)
    const patternLabRows = data.tendencies.slice(0, 25).map((t) => ({
      Condition_Field: t.condition1,
      Condition_Value: t.condition2Value ? `${t.condition1Value} + ${t.condition2Value}` : t.condition1Value,
      Outcome_Field: t.primaryDimension,
      Outcome_Value: t.primaryValue,
      Comparable_N: t.denominatorN,
      Matching_N: t.numeratorN,
      Rate: t.rate,
      Baseline_Rate: t.baselineRate,
      Lift: t.lift,
      Strength: t.strength,
      Actionable: t.actionable,
      Primary_Attack: t.primaryAttack || '',
      Counter: t.counter || '',
      Scout_Note: t.scoutStatement
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(patternLabRows, {
        header: [
          'Condition_Field',
          'Condition_Value',
          'Outcome_Field',
          'Outcome_Value',
          'Comparable_N',
          'Matching_N',
          'Rate',
          'Baseline_Rate',
          'Lift',
          'Strength',
          'Actionable',
          'Primary_Attack',
          'Counter',
          'Scout_Note'
        ]
      }),
      'CUSTOM_PATTERN_LAB'
    );

    // 17. AUTO_GAME_PLAN Sheet (P0-EXP-04: Use real linked tendency Rate and Lift instead of frequency1to5*20% or 'Elevated')
    const tendencyById = new Map(data.tendencies.map((t) => [t.tendencyId, t]));
    const autoGamePlanRows = data.vulnerabilities.map((v, idx) => {
      const linkedTendencyId = v.supportingTendencyIds?.[0];
      const linkedTendency = linkedTendencyId ? tendencyById.get(linkedTendencyId) : undefined;
      return {
        Rank: idx + 1,
        VPS: v.vps,
        Score: v.vps * 5,
        Priority: v.priority,
        Evidence_Basis:
          v.evidenceBasis ||
          (v.isProvisional ? 'PROVISIONAL_RULE_LIBRARY' : 'OBSERVED_OPPONENT_EVIDENCE'),
        Pattern: v.playerOrStructure,
        Condition: v.triggerContext,
        Detected_Behavior: v.observedBehavior,
        N: v.sampleN,
        Frequency_Score_1to5: v.frequency1to5,
        Rate:
          linkedTendency !== undefined
            ? `${(linkedTendency.rate * 100).toFixed(1)}%`
            : 'N/A (Direct Breakdown)',
        Lift:
          linkedTendency !== undefined
            ? `${linkedTendency.lift.toFixed(2)}x`
            : 'N/A',
        Supporting_Snap_IDs: (v.supportingSnapIds || []).join(', '),
        Primary_Attack: v.primaryAttack,
        Counter_Expected_Adjustment: `${v.expectedDefensiveAnswer} -> Counter: ${v.counter}`
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(autoGamePlanRows), 'AUTO_GAME_PLAN');

    // 18. Supplemental FIELD_CONFIDENCE Sheet (Section 33)
    const fieldConfidenceRows = ExcelExportService.buildFieldConfidenceRows(data.snaps);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(fieldConfidenceRows), 'FIELD_CONFIDENCE');

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }
}
