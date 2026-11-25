import { z } from 'zod';
import { Type, Schema } from '@google/genai';
import { MotionEvidenceSchema } from '../analytics/temporalMotionEvidence';

export const SCHEMA_VERSION = '7.1.0';

export const PlayTypeSchema = z
  .enum(['RUN', 'PASS', 'RPO', 'SCREEN', 'SPECIAL_TEAMS', 'UNKNOWN'])
  .catch('UNKNOWN');

export const ConfidenceLevelSchema = z
  .enum(['CONFIRMED', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'])
  .catch('UNKNOWN');

export const FilmAngleSchema = z
  .enum([
    'ALL-22 / SIDELINE',
    'SIDELINE',
    'ENDZONE',
    'DRONE',
    'BROADCAST',
    'CROPPED',
    'SCREENSHOT',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const FilmQualitySchema = z
  .enum([
    'A — EXCELLENT',
    'B — GOOD',
    'C — LIMITED',
    'D — POOR',
    'F — UNUSABLE',
    'CLEAN',
    'MEDIUM',
    'GRAINY',
    'CUTOFF',
    'USABLE',
    'OBSCURED',
    'TOO TIGHT',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const OffensivePersonnelSchema = z
  .enum([
    '00P',
    '10P',
    '11P',
    '12P',
    '13P',
    '20P',
    '21P',
    '22P',
    'EMPTY',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const DefensivePersonnelSchema = z
  .enum([
    '4-3 BASE',
    '3-4 BASE',
    '4-2-5 NICKEL',
    '3-3-5 NICKEL',
    '4-1-6 DIME',
    'GOAL LINE',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const DefensiveFrontSchema = z
  .enum([
    'OVER',
    'UNDER',
    'ODD',
    'EVEN',
    'TITE',
    'MINT',
    'BEAR',
    'OKIE',
    'PENNY',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const SafetyShellSchema = z
  .enum([
    '0-HIGH',
    '1-HIGH',
    '2-HIGH',
    '3-HIGH',
    'ROTATING',
    'RED_GOAL',
    'MOFC',
    'MOFO',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const CoverageCallSchema = z
  .enum([
    'COVER 0',
    'COVER 1',
    'COVER 1 HOLE',
    'COVER 1 RAT',
    'COVER 2',
    'TAMPA 2',
    'COVER 3 SKY',
    'COVER 3 CLOUD',
    'COVER 3 BUZZ',
    'COVER 3 MATCH / RIP-LIZ',
    'COVER 4 QUARTERS',
    'COVER 4 MOD',
    'COVER 4 MEG',
    '2-READ / PALMS',
    'COVER 6 / QQH',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const PassProtectionSchema = z
  .enum([
    '5-MAN',
    'FULL SLIDE',
    'HALF-SLIDE',
    'BOB',
    '6-MAN',
    '7-MAN',
    'MAX PROTECT',
    'CHECK-RELEASE',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const RunFamilySchema = z
  .enum([
    'INSIDE ZONE',
    'OUTSIDE / WIDE ZONE',
    'DUO',
    'POWER',
    'COUNTER',
    'PIN & PULL',
    'ZONE READ',
    'DRAW',
    'OTHER',
    'NONE',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const PassConceptSchema = z
  .enum([
    'MESH',
    'DAGGER',
    'SMASH',
    'FLOOD / SAIL',
    'Y-CROSS',
    'SPACING',
    'DRIVE',
    'MILLS',
    'VERTICALS',
    'STICK',
    'SNAG',
    'LEVELS',
    'SHALLOW',
    'SPOT',
    'CURL-FLAT',
    'OTHER',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const PressureTypeSchema = z
  .enum([
    'NONE',
    '4-MAN',
    '5-MAN',
    '6+',
    'CREEPER',
    'SIMULATED PRESSURE',
    'DOUBLE MUG',
    'GREEN DOG',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

export const BreakdownPointSchema = z
  .enum([
    'ALIGNMENT',
    'ASSIGNMENT',
    'TECHNIQUE',
    'LEVERAGE',
    'COMMUNICATION',
    'RECOGNITION',
    'TIMING',
    'DECISION',
    'MULTIPLE',
    'NONE',
    'UNKNOWN'
  ])
  .catch('UNKNOWN');

const nonNullStringWithDefault = (fallback = 'UNKNOWN') =>
  z
    .string()
    .nullable()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v : fallback));

const normalizeEnumText = (v: unknown) => (typeof v === 'string' ? v.toUpperCase().trim() : v);

export const ReceiverDistributionSchema = z.preprocess(
  normalizeEnumText,
  z.enum([
    '0X4', '4X0', '0X5', '5X0',
    '0X3', '3X0',
    '1X1', '1X2', '2X1', '1X3', '3X1',
    '2X2', '2X3', '3X2', '1X4', '4X1',
    'UNKNOWN'
  ]).catch('UNKNOWN')
);

export const FormationSideSchema = z.preprocess(
  normalizeEnumText,
  z.enum(['LEFT', 'RIGHT', 'NONE', 'UNKNOWN']).catch('UNKNOWN')
);

export const FormationPresentationSchema = z.preprocess(
  (v) => {
    if (typeof v !== 'string') return v;
    const u = v.toUpperCase().trim();
    if (u === 'STANDARD' || u === 'SPREAD' || u === 'OPEN') return 'NORMAL';
    return u;
  },
  z.enum(['NORMAL', 'BUNCH', 'STACK', 'CONDENSED', 'TIGHT', 'NUB', 'UNKNOWN']).catch('UNKNOWN')
);

export const FormationGeometrySchema = z.object({
  classificationMoment: z.literal('AT_SNAP'),
  preMotionDistribution: ReceiverDistributionSchema.optional(),
  atSnapDistribution: ReceiverDistributionSchema,
  eligibleLeft: z.number().int().min(0).max(5).nullable().catch(null),
  eligibleRight: z.number().int().min(0).max(5).nullable().catch(null),
  backfieldEligibleCount: z.number().int().min(0).max(3).nullable().catch(null),
  attachedEligibleLeft: z.number().int().min(0).max(3).nullable(),
  attachedEligibleRight: z.number().int().min(0).max(3).nullable(),
  detachedEligibleLeft: z.number().int().min(0).max(5).nullable(),
  detachedEligibleRight: z.number().int().min(0).max(5).nullable(),
  emptyBackfield: z.boolean().nullable().catch(null),
  tripsSide: FormationSideSchema,
  bunchSide: FormationSideSchema,
  stackSide: FormationSideSchema,
  nubSide: FormationSideSchema,
  presentation: FormationPresentationSchema,
  evidenceFrameIndices: z.array(z.number().int().min(0).max(40)).default([]),
  confidence: ConfidenceLevelSchema,
  notes: z.array(z.string()).default([])
});

export const FormationVerifierResponseSchema = z.object({
  status: z.enum(['VERIFIED', 'CORRECTED', 'CONTESTED', 'UNVERIFIED']).catch('UNVERIFIED'),
  agreesWithFilmTagger: z.boolean(),
  correctedFormationFamily: nonNullStringWithDefault('UNKNOWN'),
  correctedFormation: nonNullStringWithDefault('UNKNOWN'),
  geometry: FormationGeometrySchema,
  // Raw per-player census; validated and turned into counts by server/football/playerCensus.ts.
  census: z.unknown().optional(),
  issues: z.array(z.string()).default([]),
  explanation: z.string().min(1)
});

export const FilmTaggerObservationSchema = z.object({
  phase: z
    .enum([
      'PRE-SNAP',
      'SNAP',
      'SNAP / INITIAL KEYS',
      'EARLY POST-SNAP',
      'POST-SNAP DEVELOPMENT',
      'CONCEPT DEVELOPMENT',
      'DECISION / THROW',
      'BREAKDOWN POINT',
      'FINISH / AFTERMATH',
      'UNKNOWN'
    ])
    .catch('UNKNOWN'),
  unit: z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS', 'UNKNOWN']).catch('UNKNOWN'),
  playerId: z.string().nullable().optional(),
  observationType: z.string().min(1),
  observedFact: z.string().min(1),
  confidence: ConfidenceLevelSchema,
  evidenceFrameIndices: z.array(z.number().int().min(0)).default([]),
  timestampStart: z.number().nullable().optional(),
  timestampEnd: z.number().nullable().optional()
});

export const FrameDeltaCitationSchema = z.object({
  startFrameOffsetSeconds: z.number(),
  endFrameOffsetSeconds: z.number(),
  observedEntity: z.string().min(1),
  kinematicObservation: z.string().min(1),
  evidenceStatus: z.literal('PROVISIONAL_MODEL_CITED').default('PROVISIONAL_MODEL_CITED')
});
export type FrameDeltaCitation = z.infer<typeof FrameDeltaCitationSchema>;

export const FieldConfidenceMapSchema = z
  .record(z.string(), ConfidenceLevelSchema)
  .nullable()
  .optional();

export const FilmTaggerResponseSchema = z.object({
  filmAngle: FilmAngleSchema,
  filmQuality: FilmQualitySchema,
  offensivePersonnel: OffensivePersonnelSchema,
  formationFamily: nonNullStringWithDefault('UNKNOWN'),
  formation: nonNullStringWithDefault('UNKNOWN'),
  backfield: nonNullStringWithDefault('UNKNOWN'),
  motion: nonNullStringWithDefault('UNKNOWN'),
  motionEvidence: MotionEvidenceSchema.optional(),
  formationGeometry: FormationGeometrySchema,
  defensivePersonnel: DefensivePersonnelSchema,
  front: DefensiveFrontSchema,
  boxCount: z.number().int().min(0).max(11).nullable().catch(null),
  dlTechniques: z.string().nullable().optional(),
  // Raw model output; server/football/defensiveAlignment.ts validates it before anything is stored.
  defensiveAlignment: z.unknown().optional(),
  // Raw per-player census; server/football/playerCensus.ts validates it and derives the counts.
  offenseCensus: z.unknown().optional(),
  shellPre: SafetyShellSchema,
  rotation: nonNullStringWithDefault('UNKNOWN'),
  playType: PlayTypeSchema,
  runFamily: RunFamilySchema,
  passConcept: PassConceptSchema,
  protection: PassProtectionSchema,
  pressureType: PressureTypeSchema,
  pressureCount: z.number().int().min(0).max(11).nullable().catch(null),
  resultType: nonNullStringWithDefault('UNKNOWN'),
  yardsGained: z.number().nullable().catch(null),
  confidence: ConfidenceLevelSchema,
  fieldConfidence: FieldConfidenceMapSchema,
  observations: z.array(FilmTaggerObservationSchema).min(1),
  limitations: z.array(z.string()).default([])
});

export const TacticalAnalystResponseSchema = z.object({
  primaryPlayTypeHypothesis: PlayTypeSchema.default('UNKNOWN'),
  primaryCoverageHypothesis: CoverageCallSchema,
  primaryCoverageConfidence: ConfidenceLevelSchema,
  alternativeCoverageHypothesis: CoverageCallSchema.nullable().optional(),
  alternativeCoverageConfidence: ConfidenceLevelSchema.nullable().optional(),
  uncertaintyReason: z.string().nullable().optional(),
  primaryFrontHypothesis: DefensiveFrontSchema,
  primaryRunConceptHypothesis: RunFamilySchema.nullable().optional(),
  primaryPassConceptHypothesis: PassConceptSchema.nullable().optional(),
  schemeWin: z.boolean(),
  executionWin: z.boolean(),
  opponentError: z.boolean(),
  expectedResponsibility: z.string().nullable().optional(),
  observedAction: z.string().min(1),
  resultingConflict: z.string().min(1),
  breakdownType: BreakdownPointSchema,
  breakdownPoint: z.string().nullable().optional(),
  gamePlanNote: z.string().nullable().optional(),
  primaryProtectionHypothesis: PassProtectionSchema.nullable().optional(),
  frameDeltaCitations: z.array(FrameDeltaCitationSchema).optional().default([]),
  fieldConfidence: FieldConfidenceMapSchema
});

export const QCValidatorResponseSchema = z.object({
  formationRecount: FormationGeometrySchema,
  motionEvidence: MotionEvidenceSchema.optional(),
  evidenceConflict: z.boolean(),
  classificationConflict: z.boolean(),
  cameraLimitation: z.boolean(),
  assignmentAssumption: z.boolean(),
  resultBias: z.boolean(),
  confidenceInflation: z.boolean(),
  formationConflict: z.boolean().default(false),
  personnelConflict: z.boolean().default(false),
  frontConflict: z.boolean().default(false),
  conceptConflict: z.boolean().default(false),
  concerns: z.array(z.string()).default([]),
  recommendedAction: z.enum(['VALIDATE', 'LOWER_CONFIDENCE', 'RECLASSIFY', 'EXCLUDE']),
  adjustedConfidence: ConfidenceLevelSchema.nullable().optional(),
  reclassifiedCoverage: CoverageCallSchema.nullable().optional(),
  comment: z.string().min(1)
});

// ============================================================================
// Native Vertex AI (@google/genai) Structured Output Response Schemas
// Passed alongside responseMimeType: 'application/json' and verified via Zod
// ============================================================================

const CONFIDENCE_ENUM = ['CONFIRMED', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'];

/** Optional on purpose: the raw object is checked on the server, a missing or broken census just means "not read". */
const CENSUS_VERTEX_SCHEMA: Schema = {
  type: Type.OBJECT,
  nullable: true,
  properties: {
    defenseOnScreen: { type: Type.STRING },
    orientationEvidence: { type: Type.STRING },
    players: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          role: { type: Type.STRING },
          across: { type: Type.STRING },
          placement: { type: Type.STRING },
          frameIndex: { type: Type.INTEGER },
          imagePoint: { type: Type.OBJECT, properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } }, required: ['x', 'y'], nullable: true }
        },
        required: ['role', 'across', 'placement', 'frameIndex']
      }
    }
  },
  required: ['defenseOnScreen', 'orientationEvidence', 'players']
};

const TAGGER_CENSUS_VERTEX_SCHEMA: Schema = {
  ...CENSUS_VERTEX_SCHEMA,
  properties: {
    ...(CENSUS_VERTEX_SCHEMA.properties as Record<string, unknown>),
    players: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          role: { type: Type.STRING }, across: { type: Type.STRING }, placement: { type: Type.STRING }, frameIndex: { type: Type.INTEGER },
          imagePoint: { type: Type.OBJECT, properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } }, required: ['x', 'y'] }
        },
        required: ['role', 'across', 'placement', 'frameIndex', 'imagePoint']
      }
    }
  }
};

export const FilmTaggerVertexResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    filmAngle: { type: Type.STRING },
    filmQuality: { type: Type.STRING },
    offensivePersonnel: { type: Type.STRING },
    formationFamily: { type: Type.STRING },
    formation: { type: Type.STRING },
    backfield: { type: Type.STRING },
    motion: { type: Type.STRING },
    motionEvidence: {
      type: Type.OBJECT,
      properties: {
        verdict: { type: Type.STRING, enum: ['OBSERVED','NOT_OBSERVED','UNKNOWN'] },
        motionType: { type: Type.STRING },
        playerMarker: { type: Type.STRING },
        startFrameIndex: { type: Type.INTEGER, nullable: true },
        endFrameIndex: { type: Type.INTEGER, nullable: true },
        startX: { type: Type.NUMBER, nullable: true },
        startY: { type: Type.NUMBER, nullable: true },
        endX: { type: Type.NUMBER, nullable: true },
        endY: { type: Type.NUMBER, nullable: true },
        rationale: { type: Type.STRING }
      },
      required: ['verdict','motionType','playerMarker','startFrameIndex','endFrameIndex',
        'startX','startY','endX','endY','rationale']
    },
    formationGeometry: {
      type: Type.OBJECT,
      properties: {
        classificationMoment: { type: Type.STRING, enum: ['AT_SNAP'] },
        preMotionDistribution: { type: Type.STRING, nullable: true },
        atSnapDistribution: { type: Type.STRING },
        eligibleLeft: { type: Type.INTEGER, nullable: true },
        eligibleRight: { type: Type.INTEGER, nullable: true },
        backfieldEligibleCount: { type: Type.INTEGER, nullable: true },
        attachedEligibleLeft: { type: Type.INTEGER, nullable: true },
        attachedEligibleRight: { type: Type.INTEGER, nullable: true },
        detachedEligibleLeft: { type: Type.INTEGER, nullable: true },
        detachedEligibleRight: { type: Type.INTEGER, nullable: true },
        emptyBackfield: { type: Type.BOOLEAN, nullable: true },
        tripsSide: { type: Type.STRING },
        bunchSide: { type: Type.STRING },
        stackSide: { type: Type.STRING },
        nubSide: { type: Type.STRING },
        presentation: { type: Type.STRING },
        evidenceFrameIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        confidence: { type: Type.STRING, enum: CONFIDENCE_ENUM },
        notes: { type: Type.ARRAY, items: { type: Type.STRING } }
      },
      required: [
        'classificationMoment', 'atSnapDistribution', 'eligibleLeft', 'eligibleRight',
        'backfieldEligibleCount', 'attachedEligibleLeft', 'attachedEligibleRight',
        'detachedEligibleLeft', 'detachedEligibleRight', 'emptyBackfield', 'tripsSide',
        'bunchSide', 'stackSide', 'nubSide', 'presentation', 'evidenceFrameIndices',
        'confidence', 'notes'
      ]
    },
    defensivePersonnel: { type: Type.STRING },
    front: { type: Type.STRING },
    boxCount: { type: Type.INTEGER, nullable: true },
    dlTechniques: { type: Type.STRING, nullable: true },
    offenseCensus: TAGGER_CENSUS_VERTEX_SCHEMA,
    defensiveAlignment: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        nickelSide: { type: Type.STRING },
        dl: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { side: { type: Type.STRING }, technique: { type: Type.STRING }, imagePoint: { type: Type.OBJECT, properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } }, required: ['x', 'y'] }, frameIndex: { type: Type.INTEGER } }, required: ['side', 'technique', 'imagePoint', 'frameIndex'] } },
        linebackers: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { side: { type: Type.STRING }, depth: { type: Type.STRING }, imagePoint: { type: Type.OBJECT, properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } }, required: ['x', 'y'] }, frameIndex: { type: Type.INTEGER } }, required: ['side', 'depth', 'imagePoint', 'frameIndex'] } },
        secondary: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { role: { type: Type.STRING }, lane: { type: Type.STRING }, depth: { type: Type.STRING }, imagePoint: { type: Type.OBJECT, properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } }, required: ['x', 'y'] }, frameIndex: { type: Type.INTEGER } }, required: ['role', 'lane', 'depth', 'imagePoint', 'frameIndex'] } },
        evidenceFrameIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        confidence: { type: Type.STRING }
      },
      required: ['nickelSide', 'dl', 'linebackers', 'evidenceFrameIndices', 'confidence']
    },
    shellPre: { type: Type.STRING },
    rotation: { type: Type.STRING },
    playType: { type: Type.STRING },
    runFamily: { type: Type.STRING },
    passConcept: { type: Type.STRING },
    protection: { type: Type.STRING },
    pressureType: { type: Type.STRING },
    pressureCount: { type: Type.INTEGER, nullable: true },
    resultType: { type: Type.STRING },
    yardsGained: { type: Type.NUMBER, nullable: true },
    confidence: { type: Type.STRING, enum: CONFIDENCE_ENUM },
    fieldConfidence: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        offensivePersonnel: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        formationFamily: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        formation: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        motion: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        playType: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        runConcept: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        passConcept: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        protection: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        defensivePersonnel: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        front: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        shell: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        pressure: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        result: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true }
      }
    },
    observations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          phase: { type: Type.STRING },
          unit: { type: Type.STRING },
          playerId: { type: Type.STRING, nullable: true },
          observationType: { type: Type.STRING },
          observedFact: { type: Type.STRING },
          confidence: { type: Type.STRING, enum: CONFIDENCE_ENUM },
          evidenceFrameIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } }
        },
        required: ['phase', 'unit', 'observationType', 'observedFact', 'confidence', 'evidenceFrameIndices']
      }
    },
    limitations: {
      type: Type.ARRAY,
      items: { type: Type.STRING }
    }
  },
  required: [
    'filmAngle',
    'filmQuality',
    'offensivePersonnel',
    'formationFamily',
    'formation',
    'backfield',
    'motion',
    'formationGeometry',
    'defensivePersonnel',
    'front',
    'shellPre',
    'rotation',
    'playType',
    'runFamily',
    'passConcept',
    'protection',
    'pressureType',
    'resultType',
    'confidence',
    'observations',
    'limitations'
  ]
};

export const FormationVerifierVertexResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    status: { type: Type.STRING, enum: ['VERIFIED', 'CORRECTED', 'CONTESTED', 'UNVERIFIED'] },
    agreesWithFilmTagger: { type: Type.BOOLEAN },
    correctedFormationFamily: { type: Type.STRING },
    correctedFormation: { type: Type.STRING },
    geometry: {
      type: Type.OBJECT,
      properties: {
        classificationMoment: { type: Type.STRING, enum: ['AT_SNAP'] },
        preMotionDistribution: { type: Type.STRING, nullable: true },
        atSnapDistribution: { type: Type.STRING },
        eligibleLeft: { type: Type.INTEGER, nullable: true },
        eligibleRight: { type: Type.INTEGER, nullable: true },
        backfieldEligibleCount: { type: Type.INTEGER, nullable: true },
        attachedEligibleLeft: { type: Type.INTEGER, nullable: true },
        attachedEligibleRight: { type: Type.INTEGER, nullable: true },
        detachedEligibleLeft: { type: Type.INTEGER, nullable: true },
        detachedEligibleRight: { type: Type.INTEGER, nullable: true },
        emptyBackfield: { type: Type.BOOLEAN, nullable: true },
        tripsSide: { type: Type.STRING },
        bunchSide: { type: Type.STRING },
        stackSide: { type: Type.STRING },
        nubSide: { type: Type.STRING },
        presentation: { type: Type.STRING },
        evidenceFrameIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        confidence: { type: Type.STRING, enum: CONFIDENCE_ENUM },
        notes: { type: Type.ARRAY, items: { type: Type.STRING } }
      },
      required: [
        'classificationMoment', 'atSnapDistribution', 'eligibleLeft', 'eligibleRight',
        'backfieldEligibleCount', 'attachedEligibleLeft', 'attachedEligibleRight',
        'detachedEligibleLeft', 'detachedEligibleRight', 'emptyBackfield', 'tripsSide',
        'bunchSide', 'stackSide', 'nubSide', 'presentation', 'evidenceFrameIndices',
        'confidence', 'notes'
      ]
    },
    census: CENSUS_VERTEX_SCHEMA,
    issues: { type: Type.ARRAY, items: { type: Type.STRING } },
    explanation: { type: Type.STRING }
  },
  required: ['status', 'agreesWithFilmTagger', 'correctedFormationFamily', 'correctedFormation', 'geometry', 'issues', 'explanation']
};

export const TacticalAnalystVertexResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    primaryPlayTypeHypothesis: { type: Type.STRING, enum: ['RUN', 'PASS', 'RPO', 'SCREEN', 'SPECIAL_TEAMS', 'UNKNOWN'] },
    primaryCoverageHypothesis: { type: Type.STRING },
    primaryCoverageConfidence: { type: Type.STRING, enum: CONFIDENCE_ENUM },
    alternativeCoverageHypothesis: { type: Type.STRING, nullable: true },
    alternativeCoverageConfidence: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
    uncertaintyReason: { type: Type.STRING, nullable: true },
    primaryFrontHypothesis: { type: Type.STRING },
    primaryRunConceptHypothesis: { type: Type.STRING, nullable: true },
    primaryPassConceptHypothesis: { type: Type.STRING, nullable: true },
    primaryProtectionHypothesis: { type: Type.STRING, nullable: true },
    schemeWin: { type: Type.BOOLEAN },
    executionWin: { type: Type.BOOLEAN },
    opponentError: { type: Type.BOOLEAN },
    expectedResponsibility: { type: Type.STRING, nullable: true },
    observedAction: { type: Type.STRING },
    resultingConflict: { type: Type.STRING },
    breakdownType: { type: Type.STRING },
    breakdownPoint: { type: Type.STRING, nullable: true },
    gamePlanNote: { type: Type.STRING, nullable: true },
    fieldConfidence: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        playType: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        front: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        coverage: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        runConcept: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        passConcept: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        protection: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
        breakdownType: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true }
      }
    },
    frameDeltaCitations: {
      type: Type.ARRAY,
      nullable: true,
      items: {
        type: Type.OBJECT,
        properties: {
          startFrameOffsetSeconds: { type: Type.NUMBER },
          endFrameOffsetSeconds: { type: Type.NUMBER },
          observedEntity: { type: Type.STRING },
          kinematicObservation: { type: Type.STRING },
          evidenceStatus: { type: Type.STRING, enum: ['PROVISIONAL_MODEL_CITED'] }
        },
        required: [
          'startFrameOffsetSeconds',
          'endFrameOffsetSeconds',
          'observedEntity',
          'kinematicObservation',
          'evidenceStatus'
        ]
      }
    }
  },
  required: [
    'primaryPlayTypeHypothesis',
    'primaryCoverageHypothesis',
    'primaryCoverageConfidence',
    'primaryFrontHypothesis',
    'schemeWin',
    'executionWin',
    'opponentError',
    'observedAction',
    'resultingConflict',
    'breakdownType'
  ]
};

export const QCValidatorVertexResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    motionEvidence: {
      type: Type.OBJECT,
      properties: {
        verdict: { type: Type.STRING, enum: ['OBSERVED','NOT_OBSERVED','UNKNOWN'] },
        motionType: { type: Type.STRING },
        playerMarker: { type: Type.STRING },
        startFrameIndex: { type: Type.INTEGER, nullable: true },
        endFrameIndex: { type: Type.INTEGER, nullable: true },
        startX: { type: Type.NUMBER, nullable: true },
        startY: { type: Type.NUMBER, nullable: true },
        endX: { type: Type.NUMBER, nullable: true },
        endY: { type: Type.NUMBER, nullable: true },
        rationale: { type: Type.STRING }
      },
      required: ['verdict','motionType','playerMarker','startFrameIndex','endFrameIndex',
        'startX','startY','endX','endY','rationale']
    },
    formationRecount: {
      type: Type.OBJECT,
      properties: {
        classificationMoment: { type: Type.STRING, enum: ['AT_SNAP'] },
        preMotionDistribution: { type: Type.STRING, nullable: true },
        atSnapDistribution: { type: Type.STRING },
        eligibleLeft: { type: Type.INTEGER, nullable: true },
        eligibleRight: { type: Type.INTEGER, nullable: true },
        backfieldEligibleCount: { type: Type.INTEGER, nullable: true },
        attachedEligibleLeft: { type: Type.INTEGER, nullable: true },
        attachedEligibleRight: { type: Type.INTEGER, nullable: true },
        detachedEligibleLeft: { type: Type.INTEGER, nullable: true },
        detachedEligibleRight: { type: Type.INTEGER, nullable: true },
        emptyBackfield: { type: Type.BOOLEAN, nullable: true },
        tripsSide: { type: Type.STRING },
        bunchSide: { type: Type.STRING },
        stackSide: { type: Type.STRING },
        nubSide: { type: Type.STRING },
        presentation: { type: Type.STRING },
        evidenceFrameIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        confidence: { type: Type.STRING, enum: CONFIDENCE_ENUM },
        notes: { type: Type.ARRAY, items: { type: Type.STRING } }
      },
      required: [
        'classificationMoment', 'atSnapDistribution', 'eligibleLeft', 'eligibleRight',
        'backfieldEligibleCount', 'attachedEligibleLeft', 'attachedEligibleRight',
        'detachedEligibleLeft', 'detachedEligibleRight', 'emptyBackfield', 'tripsSide',
        'bunchSide', 'stackSide', 'nubSide', 'presentation', 'evidenceFrameIndices',
        'confidence', 'notes'
      ]
    },
    evidenceConflict: { type: Type.BOOLEAN },
    classificationConflict: { type: Type.BOOLEAN },
    cameraLimitation: { type: Type.BOOLEAN },
    assignmentAssumption: { type: Type.BOOLEAN },
    resultBias: { type: Type.BOOLEAN },
    confidenceInflation: { type: Type.BOOLEAN },
    formationConflict: { type: Type.BOOLEAN },
    personnelConflict: { type: Type.BOOLEAN },
    frontConflict: { type: Type.BOOLEAN },
    conceptConflict: { type: Type.BOOLEAN },
    concerns: {
      type: Type.ARRAY,
      items: { type: Type.STRING }
    },
    recommendedAction: {
      type: Type.STRING,
      enum: ['VALIDATE', 'LOWER_CONFIDENCE', 'RECLASSIFY', 'EXCLUDE']
    },
    adjustedConfidence: { type: Type.STRING, enum: CONFIDENCE_ENUM, nullable: true },
    reclassifiedCoverage: { type: Type.STRING, nullable: true },
    comment: { type: Type.STRING }
  },
  required: [
    'formationRecount',
    'evidenceConflict',
    'classificationConflict',
    'cameraLimitation',
    'assignmentAssumption',
    'resultBias',
    'confidenceInflation',
    'formationConflict',
    'personnelConflict',
    'frontConflict',
    'conceptConflict',
    'concerns',
    'recommendedAction',
    'comment'
  ]
};


// ---------------------------------------------------------------------------
// Multi-Tenant Scouting & Formation Counter-Matrix Zod Schemas
// ---------------------------------------------------------------------------

export const TeamStaffRoleSchema = z.enum([
  'HEAD_COACH',
  'COORDINATOR',
  'POSITION_COACH',
  'SCOUT',
  'PLAYER'
]);

export const TeamMembershipSchema = z.object({
  membershipId: z.string(),
  teamId: z.string(),
  userId: z.string(),
  email: z.string().email(),
  role: TeamStaffRoleSchema,
  unit: z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS']).optional(),
  status: z.enum(['ACTIVE', 'INVITED', 'SUSPENDED']),
  joinedAt: z.string()
});

export const TeamSchema = z.object({
  teamId: z.string(),
  orgId: z.string().optional(),
  name: z.string(),
  programLevel: z.enum(['PRO', 'COLLEGE', 'HIGH_SCHOOL', 'AMATEUR']),
  season: z.string(),
  activeDefensivePlaybookId: z.string().optional(),
  activeOffensivePlaybookId: z.string().optional(),
  createdAt: z.string()
});

export const PlaybookCallSchema = z.object({
  callId: z.string(),
  teamId: z.string(),
  playbookId: z.string(),
  name: z.string(),
  unit: z.enum(['DEFENSE', 'OFFENSE']),
  baseFront: DefensiveFrontSchema,
  baseCoverage: CoverageCallSchema,
  secondaryCoverage: CoverageCallSchema.optional(),
  blitzPackage: z
    .object({
      pressureType: PressureTypeSchema,
      rusherPositions: z.array(z.string())
    })
    .optional(),
  gapAssignments: z.object({
    A_L: z.string(),
    B_L: z.string(),
    C_L: z.string(),
    D_L: z.string().optional(),
    A_R: z.string(),
    B_R: z.string(),
    C_R: z.string(),
    D_R: z.string().optional()
  })
});

export const FormationCounterRuleSchema = z.object({
  ruleId: z.string(),
  teamId: z.string(),
  playbookId: z.string(),
  opponentFormationFamily: z.string(),
  personnelGroup: OffensivePersonnelSchema.optional(),
  backfieldAlignment: z.string().optional(),
  strengthSide: z.enum(['FIELD', 'BOUNDARY', 'LEFT', 'RIGHT']).optional(),
  primaryDefensiveCallId: z.string(),
  coverageCheck: CoverageCallSchema,
  runFitAlertNotes: z.string(),
  priorityOrder: z.number()
});

export const TeamPlaybookSchema = z.object({
  playbookId: z.string(),
  teamId: z.string(),
  name: z.string(),
  unit: z.enum(['DEFENSE', 'OFFENSE']),
  isDefault: z.boolean(),
  calls: z.array(PlaybookCallSchema),
  counterRules: z.array(FormationCounterRuleSchema),
  createdAt: z.string(),
  updatedAt: z.string()
});

export const FormationCounterCardSchema = z.object({
  cardId: z.string(),
  formationKey: z.string(),
  personnel: z.string(),
  formationFamily: z.string(),
  backfield: z.string(),
  strength: z.string(),
  snapCount: z.number(),
  frequencyPct: z.number(),
  sampleSizeAlert: z.boolean(),
  runPassRatio: z.object({ runPct: z.number(), passPct: z.number() }),
  runLift: z.number(),
  topRunConcept: z.object({ name: z.string(), pct: z.number(), avgYards: z.number() }),
  topPassConcept: z.object({ name: z.string(), pct: z.number(), avgYards: z.number() }),
  primaryTarget: z.string().optional(),
  primaryCarrier: z.string().optional(),
  teamCallName: z.string(),
  checkedFront: DefensiveFrontSchema,
  checkedCoverage: CoverageCallSchema,
  boxAdvantageStatus: z.enum(['LIGHT_BOX', 'NEUTRAL_BOX', 'LOADED_BOX']),
  coachingCheckNote: z.string(),
  identifiedVulnerabilities: z.array(z.string()),
  supportingSnapIds: z.array(z.string())
});

export const ScoutPacketSchema = z.object({
  packetId: z.string(),
  teamId: z.string(),
  opponent: z.string(),
  generatedAt: z.string(),
  totalAuditedSnaps: z.number(),
  runPassRatioOverall: z.object({ runPct: z.number(), passPct: z.number() }),
  topFormations: z.array(FormationCounterCardSchema),
  keyPlayers: z.array(
    z.object({
      number: z.number().optional(),
      name: z.string().optional(),
      role: z.string(),
      threatSummary: z.string(),
      targetSharePct: z.number().optional(),
      carrySharePct: z.number().optional()
    })
  ),
  coachingNotes: z.array(z.string())
});
