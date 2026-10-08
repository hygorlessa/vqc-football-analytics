export type VqcFieldMapping = {
  sourceField: string;
  vqcTarget: string;
  use: 'DIRECT_LABEL_CURRICULUM' | 'DERIVED_GEOMETRY' | 'SITUATIONAL_CONTEXT' | 'VISION_ONLY' | 'OUTCOME_ONLY';
  caution?: string;
};

export const NFL_BIG_DATA_BOWL_2025_MAPPINGS: VqcFieldMapping[] = [
  { sourceField: 'receiverAlignment', vqcTarget: 'formationGeometry.atSnapDistribution', use: 'DIRECT_LABEL_CURRICULUM', caution: 'Geometry discipline only; recount VQC film.' },
  { sourceField: 'offenseFormation', vqcTarget: 'formationFamily/formation', use: 'DIRECT_LABEL_CURRICULUM', caution: 'Do not let broad label override counted geometry.' },
  { sourceField: 'pff_runConceptPrimary', vqcTarget: 'runFamily', use: 'DIRECT_LABEL_CURRICULUM', caution: 'Use for visual-key learning, not direct transfer.' },
  { sourceField: 'pff_runConceptSecondary', vqcTarget: 'runFamilyAlternative', use: 'DIRECT_LABEL_CURRICULUM' },
  { sourceField: 'pff_runPassOption', vqcTarget: 'rpoEvidence', use: 'DIRECT_LABEL_CURRICULUM' },
  { sourceField: 'pff_passCoverage', vqcTarget: 'coverage', use: 'DIRECT_LABEL_CURRICULUM', caution: 'Current VQC coverage still requires post-snap evidence.' },
  { sourceField: 'pff_manZone', vqcTarget: 'coverageFamily.manZone', use: 'DIRECT_LABEL_CURRICULUM' },
  { sourceField: 'playAction', vqcTarget: 'qbAction.playAction', use: 'DIRECT_LABEL_CURRICULUM' },
  { sourceField: 'dropbackType', vqcTarget: 'qbAction.dropbackType', use: 'DIRECT_LABEL_CURRICULUM' },
  { sourceField: 'rushLocationType', vqcTarget: 'runDirection', use: 'DIRECT_LABEL_CURRICULUM', caution: 'Direction is not run concept.' },
  { sourceField: 'down', vqcTarget: 'down', use: 'SITUATIONAL_CONTEXT' },
  { sourceField: 'yardsToGo', vqcTarget: 'distance', use: 'SITUATIONAL_CONTEXT' },
  { sourceField: 'yardlineNumber', vqcTarget: 'yardLine/fieldZone', use: 'SITUATIONAL_CONTEXT' },
  { sourceField: 'gameClock', vqcTarget: 'clock', use: 'SITUATIONAL_CONTEXT' },
  { sourceField: 'yardsGained', vqcTarget: 'yardsGained', use: 'OUTCOME_ONLY', caution: 'Never back-fit scheme from outcome.' },
  { sourceField: 'expectedPointsAdded', vqcTarget: 'advancedOutcomeContext', use: 'OUTCOME_ONLY' },
  { sourceField: 'frameType', vqcTarget: 'temporalPhase', use: 'DERIVED_GEOMETRY' },
  { sourceField: 'event', vqcTarget: 'temporalAnchor', use: 'DERIVED_GEOMETRY' },
  { sourceField: 'x/y', vqcTarget: 'playerFieldCoordinates', use: 'DERIVED_GEOMETRY' },
  { sourceField: 's/a/dis', vqcTarget: 'playerKinematics', use: 'DERIVED_GEOMETRY' },
  { sourceField: 'o/dir', vqcTarget: 'playerOrientationAndMotionDirection', use: 'DERIVED_GEOMETRY' },
  { sourceField: 'wasInitialPassRusher', vqcTarget: 'pressure.initialRusher', use: 'DIRECT_LABEL_CURRICULUM' },
  { sourceField: 'causedPressure', vqcTarget: 'pressure.outcome', use: 'OUTCOME_ONLY' },
];

export const EXTERNAL_SOURCE_TO_VQC_CAPABILITIES = {
  NFL_BDB_2025: ['FORMATION_GEOMETRY', 'RUN_CONCEPT', 'COVERAGE', 'PRESSURE', 'SITUATION', 'TRACKING'],
  FOOTBALL_PLAYER_TRACKING: ['PLAYER_DETECTION', 'PLAYER_COUNTING', 'TRACK_IDENTITY', 'COACH_VIEW_ROBUSTNESS'],
  MUVY: ['VIEWPOINT', 'OCCLUSION', 'BLUR', 'MULTI_VIEW', 'OBJECT_GROUNDING'],
  VIDEONET: ['ACTION_RECOGNITION', 'HARD_NEGATIVES', 'FEW_SHOT_VIDEO_COMPARISON'],
  SPORTR: ['VISUAL_GROUNDING', 'TACTIC_REASONING', 'RULE_REASONING', 'LOCALIZATION', 'ADVERSARIAL_QC'],
  SPORTS_1M: ['BROAD_DOMAIN_RECOGNITION_ONLY'],
} as const;
