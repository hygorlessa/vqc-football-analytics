export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'vqc_theme';

/** The saved choice if it is valid, otherwise dark (the look the app always had). */
export function resolveThemeMode(stored: string | null | undefined): ThemeMode {
  return stored === 'light' || stored === 'dark' ? stored : 'dark';
}

export const oppositeThemeMode = (mode: ThemeMode): ThemeMode => (mode === 'light' ? 'dark' : 'light');

/** Class that gives one block the opposite palette of the page (the inset panels of the design). */
export const themeScopeClass = (mode: ThemeMode): string => `vqc-theme-${mode}`;

export function readStoredThemeMode(storage: Pick<Storage, 'getItem'> | null): ThemeMode {
  try {
    return resolveThemeMode(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

export function writeStoredThemeMode(storage: Pick<Storage, 'setItem'> | null, mode: ThemeMode): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Storage can be blocked (private window): the choice then lasts for this visit only.
  }
}
