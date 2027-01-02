import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

const STORAGE_KEY = 'templeos_public_theme';
const KovilThemeContext = createContext(null);

function normalizeTheme(value) {
  return value === 'night' ? 'night' : 'sandal';
}

function readStoredTheme() {
  try {
    return normalizeTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'sandal';
  }
}

/**
 * Stores the public/devotee Kovil Seva theme preference ('sandal' | 'night').
 * Intentionally does NOT mutate document.documentElement on mount so admin/super
 * routes keep their 'sacred-ivory' theme untouched. KovilLayout applies it.
 */
export function KovilThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readStoredTheme);

  const applyThemeToDocument = useCallback((nextTheme) => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', normalizeTheme(nextTheme));
    }
  }, []);

  const setTheme = useCallback(
    (next) => {
      const normalized = normalizeTheme(next);
      setThemeState(normalized);
      try {
        localStorage.setItem(STORAGE_KEY, normalized);
      } catch {
        // Ignore storage errors (private mode / quota).
      }
      return normalized;
    },
    []
  );

  const toggleTheme = useCallback(() => {
    let nextValue = 'night';
    setThemeState((prev) => {
      nextValue = prev === 'night' ? 'sandal' : 'night';
      try {
        localStorage.setItem(STORAGE_KEY, nextValue);
      } catch {
        // Ignore storage errors.
      }
      return nextValue;
    });
    return nextValue;
  }, []);

  const value = useMemo(
    () => ({ theme, setTheme, toggleTheme, applyThemeToDocument, isNight: theme === 'night' }),
    [theme, setTheme, toggleTheme, applyThemeToDocument]
  );

  return <KovilThemeContext.Provider value={value}>{children}</KovilThemeContext.Provider>;
}

export function useKovilTheme() {
  const ctx = useContext(KovilThemeContext);
  if (!ctx) {
    return {
      theme: 'sandal',
      isNight: false,
      setTheme: () => 'sandal',
      toggleTheme: () => 'night',
      applyThemeToDocument: () => {},
    };
  }
  return ctx;
}
