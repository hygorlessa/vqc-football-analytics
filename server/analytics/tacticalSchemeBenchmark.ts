import { z } from 'zod';
import type { SnapMaster, PassConcept, CoverageCall, PassProtection } from '../types/football';

export type BenchmarkPartition = 'DEVELOPMENT' | 'HOLDOUT';

const ReferenceLabelSchema = z.string().trim().min(1).max(64).nullable().optional();

/** Body of POST /snaps/:id/coach-tactical-references: unknown keys, empty references and oversized labels fail closed. */
export const CoachTacticalReferenceInputSchema = z.object({
  passConcept: ReferenceLabelSchema,
  coverage: ReferenceLabelSchema,
  protection: ReferenceLabelSchema,
  partition: z.enum(['DEVELOPMENT', 'HOLDOUT']).optional()
}).strict().refine(
  (v) => Boolean(v.passConcept || v.coverage || v.protection),
  { message: 'At least one of passConcept, coverage or protection is required.' }
);

export interface CoachTacticalReference {
  snapId: string;
  gameId: string;
  ownerId: string;
  evidenceVersion?: number;
  passConcept?: PassConcept | null;
  coverage?: CoverageCall | null;
  protection?: PassProtection | null;
  partition: BenchmarkPartition;
  provenance: 'COACH_VERIFIED_INDEPENDENT';
  createdAt?: string;
}

export const COVERAGE_RULE_TO_FAMILY_MAP: Record<string, string> = {
  'COVER 0': 'COVER_0',
  'COVER 1': 'COVER_1',
  'COVER 1 HOLE': 'COVER_1',
  'COVER 1 RAT': 'COVER_1',
  'COVER 2': 'COVER_2',
  'TAMPA 2': 'COVER_2',
  'COVER 3 SKY': 'COVER_3',
  'COVER 3 CLOUD': 'COVER_3',
  'COVER 3 BUZZ': 'COVER_3',
  'COVER 3 MATCH / RIP-LIZ': 'COVER_3',
  'COVER 4 QUARTERS': 'COVER_4',
  'COVER 4 MOD': 'COVER_4',
  'COVER 4 MEG': 'COVER_4',
  '2-READ / PALMS': 'COVER_4',
  'COVER 6 / QQH': 'COVER_6'
};

export interface SchemeDimensionMetric {
  dimension: 'passConcept' | 'coverage' | 'coverageFamily' | 'protection';
  partition: BenchmarkPartition;
  samples: number;
  exactMatch: number;
  mismatch: number;
  unclassified: number;
  scorable: number;
  agreementRate: number | null;
}

export interface TacticalBenchmarkCase {
  snapId: string;
  gameId: string;
  partition: BenchmarkPartition;
  modelPassConcept: string;
  coachPassConcept: string;
  passConceptMatch: boolean;
  modelCoverage: string;
  coachCoverage: string;
  coverageMatch: boolean;
  coverageFamilyMatch: boolean;
  modelProtection: string;
  coachProtection: string;
  protectionMatch: boolean;
  frameDeltaCitationsCount: number;
}

export interface TacticalBenchmarkReport {
  title: 'Tactical Scheme Ground Truth Benchmark';
  generatedAt: string;
  totalReferenceCount: number;
  developmentCount: number;
  holdoutCount: number;
  metrics: SchemeDimensionMetric[];
  summary: {
    holdoutRouteAgreementRate: number | null;
    holdoutCoverageMatchRate: number | null;
    holdoutCoverageFamilyRate: number | null;
    holdoutProtectionRate: number | null;
    passesVerificationGates: boolean;
  };
  cases: TacticalBenchmarkCase[];
}

function calculateMetric(
  dimension: 'passConcept' | 'coverage' | 'coverageFamily' | 'protection',
  partition: BenchmarkPartition,
  cases: TacticalBenchmarkCase[]
): SchemeDimensionMetric {
  const filtered = cases.filter((c) => c.partition === partition);
  let exactMatch = 0;
  let mismatch = 0;
  let unclassified = 0;

  for (const c of filtered) {
    if (dimension === 'passConcept') {
      if (!c.coachPassConcept || c.coachPassConcept === 'UNKNOWN') continue;
      if (!c.modelPassConcept || c.modelPassConcept === 'UNKNOWN') unclassified++;
      else if (c.passConceptMatch) exactMatch++;
      else mismatch++;
    } else if (dimension === 'coverage') {
      if (!c.coachCoverage || c.coachCoverage === 'UNKNOWN') continue;
      if (!c.modelCoverage || c.modelCoverage === 'UNKNOWN') unclassified++;
      else if (c.coverageMatch) exactMatch++;
      else mismatch++;
    } else if (dimension === 'coverageFamily') {
      if (!c.coachCoverage || c.coachCoverage === 'UNKNOWN') continue;
      if (!c.modelCoverage || c.modelCoverage === 'UNKNOWN') unclassified++;
      else if (c.coverageFamilyMatch) exactMatch++;
      else mismatch++;
    } else if (dimension === 'protection') {
      if (!c.coachProtection || c.coachProtection === 'UNKNOWN') continue;
      if (!c.modelProtection || c.modelProtection === 'UNKNOWN') unclassified++;
      else if (c.protectionMatch) exactMatch++;
      else mismatch++;
    }
  }

  const samples = filtered.length;
  const scorable = exactMatch + mismatch;
  const agreementRate = scorable > 0 ? Number(((exactMatch / scorable) * 100).toFixed(1)) : null;

  return {
    dimension,
    partition,
    samples,
    exactMatch,
    mismatch,
    unclassified,
    scorable,
    agreementRate
  };
}

export function computeTacticalSchemeBenchmark(
  snaps: readonly SnapMaster[],
  references: readonly CoachTacticalReference[]
): TacticalBenchmarkReport {
  const snapMap = new Map<string, SnapMaster>();
  for (const s of snaps) {
    snapMap.set(s.snapId, s);
  }

  const cases: TacticalBenchmarkCase[] = [];
  let devCount = 0;
  let holdoutCount = 0;

  for (const ref of references) {
    if (ref.provenance !== 'COACH_VERIFIED_INDEPENDENT') {
      continue;
    }

    if (ref.partition === 'HOLDOUT') holdoutCount++;
    else devCount++;

    const snap = snapMap.get(ref.snapId);
    const modelPassConcept = snap?.passConcept || 'UNKNOWN';
    const coachPassConcept = ref.passConcept || 'UNKNOWN';
    const passConceptMatch =
      coachPassConcept !== 'UNKNOWN' &&
      modelPassConcept !== 'UNKNOWN' &&
      coachPassConcept === modelPassConcept;

    const modelCoverage = snap?.coverage || 'UNKNOWN';
    const coachCoverage = ref.coverage || 'UNKNOWN';
    const coverageMatch =
      coachCoverage !== 'UNKNOWN' &&
      modelCoverage !== 'UNKNOWN' &&
      coachCoverage === modelCoverage;

    const modelFamily = COVERAGE_RULE_TO_FAMILY_MAP[modelCoverage] || modelCoverage;
    const coachFamily = COVERAGE_RULE_TO_FAMILY_MAP[coachCoverage] || coachCoverage;
    const coverageFamilyMatch =
      coachCoverage !== 'UNKNOWN' &&
      modelCoverage !== 'UNKNOWN' &&
      modelFamily === coachFamily;

    const modelProtection = snap?.protection || 'UNKNOWN';
    const coachProtection = ref.protection || 'UNKNOWN';
    const protectionMatch =
      coachProtection !== 'UNKNOWN' &&
      modelProtection !== 'UNKNOWN' &&
      coachProtection === modelProtection;

    const citationsCount = Array.isArray(snap?.frameDeltaCitations)
      ? snap.frameDeltaCitations.length
      : 0;

    cases.push({
      snapId: ref.snapId,
      gameId: ref.gameId,
      partition: ref.partition,
      modelPassConcept,
      coachPassConcept,
      passConceptMatch,
      modelCoverage,
      coachCoverage,
      coverageMatch,
      coverageFamilyMatch,
      modelProtection,
      coachProtection,
      protectionMatch,
      frameDeltaCitationsCount: citationsCount
    });
  }

  const dimensions: Array<'passConcept' | 'coverage' | 'coverageFamily' | 'protection'> = [
    'passConcept',
    'coverage',
    'coverageFamily',
    'protection'
  ];

  const metrics: SchemeDimensionMetric[] = [];
  for (const dim of dimensions) {
    metrics.push(calculateMetric(dim, 'DEVELOPMENT', cases));
    metrics.push(calculateMetric(dim, 'HOLDOUT', cases));
  }

  const holdoutRoute = metrics.find((m) => m.dimension === 'passConcept' && m.partition === 'HOLDOUT')?.agreementRate ?? null;
  const holdoutCoverage = metrics.find((m) => m.dimension === 'coverage' && m.partition === 'HOLDOUT')?.agreementRate ?? null;
  const holdoutFamily = metrics.find((m) => m.dimension === 'coverageFamily' && m.partition === 'HOLDOUT')?.agreementRate ?? null;
  const holdoutProtection = metrics.find((m) => m.dimension === 'protection' && m.partition === 'HOLDOUT')?.agreementRate ?? null;

  // Verification Gate Thresholds: Route >= 85%, Coverage Family >= 80%, Protection >= 80% (when scorable >= 5)
  const passesVerificationGates =
    (holdoutRoute === null || holdoutRoute >= 85.0) &&
    (holdoutFamily === null || holdoutFamily >= 80.0) &&
    (holdoutProtection === null || holdoutProtection >= 80.0);

  return {
    title: 'Tactical Scheme Ground Truth Benchmark',
    generatedAt: new Date().toISOString(),
    totalReferenceCount: references.length,
    developmentCount: devCount,
    holdoutCount: holdoutCount,
    metrics,
    summary: {
      holdoutRouteAgreementRate: holdoutRoute,
      holdoutCoverageMatchRate: holdoutCoverage,
      holdoutCoverageFamilyRate: holdoutFamily,
      holdoutProtectionRate: holdoutProtection,
      passesVerificationGates
    },
    cases
  };
}

