/**
 * An opponent id becomes a Firestore document id (opponents/{id}). It must be ONE path segment: an id such as "x/memberships/y"
 * would address a nested document, outside the ownership check, and a membership-shaped document there is trusted by collection-group queries.
 * The server generates OPP-<uuid>; this accepts that and any plain token, and nothing with a path separator or a reserved shape.
 */
export const OPPONENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export function isSafeOpponentId(value: unknown): value is string {
  return typeof value === 'string' && OPPONENT_ID_PATTERN.test(value);
}
