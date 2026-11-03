import fs from 'fs';
import type {
  ClipRecord,
  GameRecord,
  OpponentRecord,
  QCReview,
  RawObservation,
  TacticalAnalysis
} from '../types/football';

/**
 * Optional, machine-local seed for development with the operator's own films.
 * Real clips, their paths and their analyses never live in Git (AGENTS.md): this reads a JSON file that stays
 * outside the repository, only when VQC_LOCAL_SEED_FILE points at it and never in production. A missing,
 * oversized or malformed file seeds nothing (fail closed); its content is never logged.
 */
export interface LocalSeed {
  opponents: OpponentRecord[];
  games: GameRecord[];
  clips: ClipRecord[];
  observations: RawObservation[];
  tactical: TacticalAnalysis[];
  qc: QCReview[];
}

export const LOCAL_SEED_MAX_BYTES = 8 * 1024 * 1024;
const SEED_KEYS = ['opponents', 'games', 'clips', 'observations', 'tactical', 'qc'] as const;

const emptySeed = (): LocalSeed => ({ opponents: [], games: [], clips: [], observations: [], tactical: [], qc: [] });

export function loadLocalSeed(env: NodeJS.ProcessEnv = process.env): LocalSeed {
  const file = env.VQC_LOCAL_SEED_FILE;
  if (!file || env.NODE_ENV === 'production') return emptySeed();
  try {
    if (fs.statSync(file).size > LOCAL_SEED_MAX_BYTES) throw new Error('too large');
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    const record = parsed as Record<string, unknown>;
    const seed = emptySeed();
    for (const key of SEED_KEYS) {
      const value = record[key];
      if (value === undefined) continue;
      if (!Array.isArray(value) || value.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) throw new Error(`invalid ${key}`);
      (seed[key] as unknown[]) = value;
    }
    return seed;
  } catch (error) {
    console.warn(`[VQC] VQC_LOCAL_SEED_FILE ignored: ${error instanceof Error ? error.message : 'unreadable'}`);
    return emptySeed();
  }
}
