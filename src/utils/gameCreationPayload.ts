import type { CreateGameCoachInput } from '../../server/schemas/mutationDtoSchemas';

export interface GameCreationFormValues {
  opponent: string;
  season: string;
  date: string;
  location: 'Home' | 'Away' | 'Neutral';
  targetUnit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  notes: string;
}

/**
 * Explicitly select coach-owned properties when creating a game.
 * Server-owned counters and audit fields must NEVER leave the browser.
 * The backend remains the authority for totals initialized to zero.
 */
export function buildCreateGamePayload(form: GameCreationFormValues): CreateGameCoachInput {
  const opponent = form.opponent.trim();
  return {
    opponent,
    season: form.season.trim(),
    date: form.date,
    location: form.location,
    targetTeam: opponent,
    targetUnit: form.targetUnit,
    notes: form.notes
  };
}
