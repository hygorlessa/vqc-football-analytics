import { z } from 'zod';
import {
  ConfidenceLevelSchema,
  FilmAngleSchema,
  FilmQualitySchema,
  OffensivePersonnelSchema,
  DefensivePersonnelSchema,
  DefensiveFrontSchema,
  SafetyShellSchema,
  CoverageCallSchema,
  PassProtectionSchema,
  RunFamilySchema,
  PassConceptSchema,
  PressureTypeSchema,
  BreakdownPointSchema,
  PlaybookCallSchema,
  FormationCounterRuleSchema,
  TeamStaffRoleSchema
} from './footballSchemas';

import { TEAM_LOGO_MAX_CHARS, validateTeamLogoDataUrl } from '../teams/teamLogo';

const TargetUnitSchema = z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS']);
const HashSchema = z.enum(['L', 'R', 'M', 'UNKNOWN']);
const SegmentationStatusSchema = z.enum(['UNCONFIRMED', 'COACH_CONFIRMED', 'AI_ASSISTED']);
const SnapMomentSourceSchema = z.enum(['DEFAULT_ESTIMATE', 'COACH', 'AI']);
const STTypeSchema = z.enum([
  'KICKOFF',
  'KICK_RETURN',
  'PUNT',
  'PUNT_RETURN',
  'FIELD_GOAL',
  'FG_BLOCK',
  'PAT',
  'PAT_BLOCK',
  'NONE'
]);

/**
 * Coach-allowed QC review outcomes on manual update.
 * Server-computed pipeline states (UPLOADED, TAGGED, TACTICAL_ANALYSIS_COMPLETE, FAILED)
 * and server-owned flags (auditVerified, auditCompletionSource, aiLineage, evidenceVersion)
 * can NEVER be injected by clients.
 */
const CoachQCStatusActionSchema = z.enum([
  'VALIDATED',
  'RECLASSIFIED',
  'LIMITED',
  'CONTESTED',
  'DISPUTED',
  'EXCLUDED',
  'REVIEW_REQUIRED'
]);

export const CreateGameCoachInputSchema = z
  .object({
    gameId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    opponent: z.string().min(1).max(200),
    season: z.string().min(1).max(32).default('2026'),
    date: z.string().min(1).max(32),
    location: z.string().min(1).max(120).default('Home'),
    competition: z.string().max(128).optional(),
    primaryFilmAngles: z.array(z.string().max(64)).optional(),
    targetTeam: z.string().min(1).max(200).optional(),
    targetUnit: TargetUnitSchema.default('DEFENSE'),
    notes: z.string().max(4000).optional()
  })
  .strict();

export type CreateGameCoachInput = z.input<typeof CreateGameCoachInputSchema>;

export const UpdateGameCoachInputSchema = z
  .object({
    teamId: z.string().min(1).max(128).optional(),
    opponent: z.string().min(1).max(200).optional(),
    season: z.string().min(1).max(32).optional(),
    date: z.string().min(1).max(32).optional(),
    location: z.string().min(1).max(120).optional(),
    competition: z.string().max(128).optional(),
    primaryFilmAngles: z.array(z.string().max(64)).optional(),
    targetTeam: z.string().min(1).max(200).optional(),
    targetUnit: TargetUnitSchema.optional(),
    notes: z.string().max(4000).optional()
  })
  .strict();

/**
 * Strict DTO for POST /api/snaps.
 * Enforces Zero-Fabrication on creation: clients can only provide clip & situational context.
 * All football classifications and audit/AI states are initialized by createUnanalyzedSnap.
 */
export const CreateSnapCoachInputSchema = z
  .object({
    snapId: z.string().min(1).max(128).optional(),
    gameId: z.string().min(1).max(128),
    clipId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    clipFile: z.string().min(1).max(512).optional(),
    videoUrl: z.string().max(2048).optional(),
    opponent: z.string().min(1).max(200).optional(),
    targetUnit: TargetUnitSchema.optional(),
    clipStartSeconds: z.number().min(0).optional(),
    snapMomentSeconds: z.number().min(0).optional(),
    clipEndSeconds: z.number().min(0).optional(),
    segmentationStatus: SegmentationStatusSchema.optional(),
    snapMomentSource: SnapMomentSourceSchema.optional(),
    quarter: z.number().int().min(1).max(6).nullable().optional(),
    clock: z.string().max(32).optional(),
    down: z.number().int().min(1).max(4).nullable().optional(),
    distance: z.number().int().min(0).max(99).nullable().optional(),
    fieldZone: z.string().max(64).optional(),
    hash: HashSchema.optional(),
    yardLine: z.number().int().min(1).max(99).nullable().optional(),
    filmAngle: FilmAngleSchema.optional(),
    filmQuality: FilmQualitySchema.optional(),
    notes: z.string().max(4000).optional()
  })
  .strict();

/**
 * Strict DTO for PATCH /api/snaps/:id.
 * Allows coach reclassifications, situational edits, clip window adjustments, and explicit QC review actions.
 * Rejects any attempt to inject server-owned integrity fields:
 *   ownerId, auditVerified, auditCompletionSource, isInconsistent, firstMissingStage,
 *   aiAnalysisStatus, mediaProcessingStatus, frameExtractionStatus, extractedFrames,
 *   classificationEvidence, visualEvidenceLineage, aiLineage, aiLineageHistory,
 *   evidenceVersion, currentAnalysisRunId, processingLock, retryDiagnostics.
 */
export const UpdateSnapCoachInputSchema = z
  .object({
    quarter: z.number().int().min(1).max(6).nullable().optional(),
    clock: z.string().max(32).optional(),
    down: z.number().int().min(1).max(4).nullable().optional(),
    distance: z.number().int().min(0).max(99).nullable().optional(),
    // Situational buckets are server-derived, never coach-editable.
    fieldZone: z.string().max(64).optional(),
    hash: HashSchema.optional(),
    yardLine: z.number().int().min(1).max(99).nullable().optional(),
    offenseTeam: z.string().max(200).optional(),
    defenseTeam: z.string().max(200).optional(),
    targetUnit: TargetUnitSchema.optional(),
    filmAngle: FilmAngleSchema.optional(),
    filmQuality: FilmQualitySchema.optional(),
    isSpecialTeams: z.boolean().optional(),
    stType: STTypeSchema.optional(),
    offensivePersonnel: OffensivePersonnelSchema.optional(),
    formationFamily: z.string().max(128).optional(),
    formation: z.string().max(128).optional(),
    backfield: z.string().max(128).optional(),
    strength: z.enum(['FIELD', 'BOUNDARY', 'LEFT', 'RIGHT', 'UNKNOWN']).optional(),
    motion: z.string().max(128).optional(),
    shift: z.string().max(128).optional(),
    playType: z.enum(['RUN', 'PASS', 'RPO', 'SCREEN', 'SPECIAL_TEAMS', 'UNKNOWN']).optional(),
    runFamily: RunFamilySchema.optional(),
    runConceptDetailed: z.string().max(200).optional(),
    passConcept: PassConceptSchema.optional(),
    protection: PassProtectionSchema.optional(),
    defensivePersonnel: DefensivePersonnelSchema.optional(),
    front: DefensiveFrontSchema.optional(),
    boxCount: z.number().int().min(0).max(11).nullable().optional(),
    dlTechniques: z.string().max(128).optional(),
    shellPre: SafetyShellSchema.optional(),
    rotation: z.string().max(128).optional(),
    coverageFamily: z.string().max(128).optional(),
    coverage: CoverageCallSchema.optional(),
    pressureType: PressureTypeSchema.optional(),
    pressureCount: z.number().int().min(0).max(11).nullable().optional(),
    resultType: z.string().max(128).optional(),
    yardsGained: z.number().min(-99).max(109).nullable().optional(),
    success: z.boolean().nullable().optional(),
    explosive: z.boolean().nullable().optional(),
    turnover: z.boolean().nullable().optional(),
    penalty: z.boolean().nullable().optional(),
    breakdownType: BreakdownPointSchema.optional(),
    primaryVulnerability: z.string().max(256).optional(),
    qcStatus: CoachQCStatusActionSchema.optional(),
    finalConfidence: ConfidenceLevelSchema.optional(),
    useInAnalytics: z.enum(['YES', 'LIMITED', 'NO']).optional(),
    analyticsWeight: z.number().min(0).max(1).optional(),
    notes: z.string().max(4000).optional(),
    staffConceptAlias: z.string().max(200).optional(),
    clipStartSeconds: z.number().min(0).optional(),
    snapMomentSeconds: z.number().min(0).optional(),
    clipEndSeconds: z.number().min(0).optional(),
    segmentationStatus: SegmentationStatusSchema.optional(),
    snapMomentSource: SnapMomentSourceSchema.optional(),
    reasonForChange: z.string().max(1000).optional(),
    reviewer: z.string().max(200).optional()
  })
  .strict();

/**
 * Strict DTO for POST /api/observations (manual coach observation).
 * Rejects server-owned fields: ownerId, source, evidenceVersion, analysisRunId, promptVersion, schemaVersion, modelId.
 */
export const CreateCoachObservationInputSchema = z
  .object({
    observationId: z.string().min(1).max(128).optional(),
    snapId: z.string().min(1).max(128),
    gameId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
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
      .default('SNAP'),
    unit: z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS', 'UNKNOWN']).default('DEFENSE'),
    playerId: z.string().max(64).optional(),
    observationType: z.string().min(1).max(128),
    observedFact: z.string().min(1).max(2000),
    confidence: ConfidenceLevelSchema.default('MEDIUM'),
    timestampStart: z.number().min(0).optional(),
    timestampEnd: z.number().min(0).optional(),
    sourceAngle: FilmAngleSchema.default('UNKNOWN'),
    analyst: z.string().max(200).default('Coach'),
    notes: z.string().max(2000).optional()
  })
  .strict();

export const CreateSTSnapCoachInputSchema = z
  .object({
    stRecordId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    snapId: z.string().min(1).max(128),
    stType: STTypeSchema,
    kickType: z.string().max(128).optional(),
    kickLocation: z.string().max(128).optional(),
    hangTimeSeconds: z.number().min(0).max(15).optional(),
    snapToPuntSeconds: z.number().min(0).max(10).optional(),
    snapHoldKickSeconds: z.number().min(0).max(10).optional(),
    coverageAlignment: z.string().max(200).optional(),
    gunnerAlignment: z.string().max(200).optional(),
    releaseResult: z.string().max(200).optional(),
    laneDiscipline: z.string().max(200).optional(),
    contain: z.string().max(200).optional(),
    fold: z.string().max(200).optional(),
    safetyValve: z.string().max(200).optional(),
    firstContactYard: z.number().int().min(0).max(100).optional(),
    returnStructure: z.string().max(200).optional(),
    returnTrack: z.string().max(200).optional(),
    freeDefender: z.string().max(200).optional(),
    interiorPush: z.string().max(200).optional(),
    edgePressure: z.string().max(200).optional(),
    result: z.string().min(1).max(500).default('UNKNOWN'),
    confidence: ConfidenceLevelSchema.default('MEDIUM'),
    qcStatus: CoachQCStatusActionSchema.default('REVIEW_REQUIRED'),
    notes: z.string().max(2000).optional()
  })
  .strict();

export const UpdateSTSnapCoachInputSchema = CreateSTSnapCoachInputSchema.partial().strict();

// ---------------------------------------------------------------------------
// Multi-Tenant Scouting & Playbook Mutation Schemas
// ---------------------------------------------------------------------------

export const CreatePlaybookInputSchema = z
  .object({
    teamId: z.string().min(1).max(128),
    name: z.string().min(1).max(128),
    unit: z.enum(['DEFENSE', 'OFFENSE']),
    isDefault: z.boolean().default(false),
    calls: z.array(PlaybookCallSchema).default([]),
    counterRules: z.array(FormationCounterRuleSchema).default([])
  })
  .strict();

export type CreatePlaybookInput = z.input<typeof CreatePlaybookInputSchema>;

export const UpdateFormationRuleInputSchema = z
  .object({
    teamId: z.string().min(1).max(128),
    playbookId: z.string().min(1).max(128),
    rules: z.array(FormationCounterRuleSchema)
  })
  .strict();

export type UpdateFormationRuleInput = z.input<typeof UpdateFormationRuleInputSchema>;

export const UpdateTeamStaffRoleInputSchema = z
  .object({
    teamId: z.string().min(1).max(128),
    targetUserId: z.string().min(1).max(128),
    role: TeamStaffRoleSchema,
    unit: z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS']).optional()
  })
  .strict();

export type UpdateTeamStaffRoleInput = z.input<typeof UpdateTeamStaffRoleInputSchema>;

const LogoDataUrlSchema = z
  .string()
  .max(TEAM_LOGO_MAX_CHARS)
  .refine((value) => validateTeamLogoDataUrl(value).ok, 'The logo must be a PNG, JPEG or WebP image of at most about 300 KB.');

export const CreateTeamInputSchema = z
  .object({
    name: z.string().trim().min(1).max(128),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    programLevel: z.enum(['PRO', 'COLLEGE', 'HIGH_SCHOOL', 'AMATEUR']).default('AMATEUR'),
    season: z.string().min(1).max(32).default('2026'),
    logoDataUrl: LogoDataUrlSchema.optional()
  })
  .strict();

export type CreateTeamInput = z.input<typeof CreateTeamInputSchema>;

export const UpdateTeamIdentityInputSchema = z
  .object({
    name: z.string().trim().min(1).max(128).optional(),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    /** A data URL sets the logo, null removes it. */
    logoDataUrl: LogoDataUrlSchema.nullable().optional()
  })
  .strict()
  .refine((value) => value.name !== undefined || value.primaryColor !== undefined ||
    value.secondaryColor !== undefined || value.accentColor !== undefined || value.logoDataUrl !== undefined);

export type UpdateTeamIdentityInput = z.input<typeof UpdateTeamIdentityInputSchema>;

export const CreateOwnershipTransferInputSchema = z.object({
  targetUserId: z.string().min(1).max(128)
}).strict();

export type CreateOwnershipTransferInput = z.input<typeof CreateOwnershipTransferInputSchema>;
