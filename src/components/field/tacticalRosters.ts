import type { PlayerProfile } from '../../../server/types/football';

const normalizeTeam = (value?: string | null) => String(value ?? '').trim().toUpperCase();

/**
 * Looks up a real profile for a jersey the coach typed for a field spot.
 *
 * Identity comes from the coach, never from a position heuristic and never from athletes shipped with the code
 * (AGENTS.md: a box is not a confirmed identity, and invented named athletes are not evidence). The profile must belong to
 * the given team and be the only one wearing that number; a missing team, an unknown number or a duplicate returns undefined.
 */
export function findProfileForCoachJersey(
  roster: readonly PlayerProfile[] | undefined,
  team: string | undefined,
  jerseyNo: number | undefined
): PlayerProfile | undefined {
  if (!roster?.length || !team?.trim() || !Number.isInteger(jerseyNo)) return undefined;
  const wanted = normalizeTeam(team);
  const matches = roster.filter((profile) => normalizeTeam(profile.team) === wanted && profile.jerseyNo === jerseyNo);
  return matches.length === 1 ? matches[0] : undefined;
}
