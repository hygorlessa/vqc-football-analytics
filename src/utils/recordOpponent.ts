/**
 * Which opponent a tendency or vulnerability belongs to, so a page can ask Coach Pigskin about it.
 * Same rule the Advance Scout uses: the record says so, or every snap it rests on is one opponent's, or there is only
 * one opponent in the film at all. Anything else returns '' and the page does not offer the question.
 */
export interface OpponentSnapRef { snapId: string; opponent?: string }

export function resolveRecordOpponent(
  record: { opponent?: string; supportingSnapIds?: string[]; opponentEvidence?: { supportingSnapIds?: string[] } },
  snaps: ReadonlyArray<OpponentSnapRef>
): string {
  const own = record.opponent?.trim();
  if (own) return own;
  const byId = new Map(snaps.map((s) => [s.snapId, s.opponent?.trim() ?? '']));
  const ids = record.supportingSnapIds ?? record.opponentEvidence?.supportingSnapIds ?? [];
  if (ids.length > 0) {
    const names = new Set(ids.map((id) => byId.get(id) ?? ''));
    if (names.size === 1) return [...names][0];
    return '';
  }
  const all = new Set(snaps.map((s) => s.opponent?.trim() ?? '').filter(Boolean));
  return all.size === 1 ? [...all][0] : '';
}
