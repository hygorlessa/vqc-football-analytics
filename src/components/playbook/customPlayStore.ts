/**
 * Browser-local store for "Prancheta Tática" designs, scoped to one signed-in user and one team.
 *
 * The legacy key `vqc_custom_play_designs` is shared by every user of a browser, so it is never written again: it is only
 * read by the explicit "Importar antigas" flow (legacyPlayImport). New designs live under `<base>:<uid>:<teamId>`.
 * Without a signed-in user and an active team nothing is persisted (the design stays in memory only).
 */
export const LEGACY_CUSTOM_DESIGNS_KEY = 'vqc_custom_play_designs';
export const CUSTOM_DESIGNS_BASE = 'vqc_custom_play_designs.v2';
export const SAVED_COUNTERS_BASE = 'vqc_saved_play_designs.v2';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function scopedStorageKey(base: string, uid: string | null | undefined, teamId: string | null | undefined): string | null {
  const user = (uid ?? '').trim();
  const team = (teamId ?? '').trim();
  if (!user || !team || /[:\s]/.test(user) || /[:\s]/.test(team)) return null;
  return `${base}:${user}:${team}`;
}

export function readScopedList<T>(storage: StorageLike, key: string | null): T[] {
  if (!key) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function writeScopedList<T>(storage: StorageLike, key: string | null, list: T[]): boolean {
  if (!key) return false;
  try {
    storage.setItem(key, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
