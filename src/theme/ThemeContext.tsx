import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react';
import {
  oppositeThemeMode,
  readStoredThemeMode,
  themeScopeClass,
  writeStoredThemeMode,
  type ThemeMode
} from './themeMode';

interface ThemeValue {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  /** Put this class on a block that must look like the other theme (an inset panel). */
  inverseClass: string;
}

const browserStorage = () => {
  try { return window.localStorage; } catch { return null; }
};

const fallback: ThemeValue = { mode: 'dark', setMode: () => {}, inverseClass: themeScopeClass('light') };
const ThemeContext = createContext<ThemeValue>(fallback);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setModeState] = useState<ThemeMode>(() => readStoredThemeMode(browserStorage()));

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    writeStoredThemeMode(browserStorage(), next);
  }, []);

  const value = useMemo<ThemeValue>(
    () => ({ mode, setMode, inverseClass: themeScopeClass(oppositeThemeMode(mode)) }),
    [mode, setMode]
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = (): ThemeValue => useContext(ThemeContext);
