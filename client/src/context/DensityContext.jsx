import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';

const DensityContext = createContext(null);

export function DensityProvider({ children }) {
  const { user } = useAuth();
  const storageKey = `templeos_density_${user?.id || 'guest'}`;

  const [density, setDensityState] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === 'compact' ? 'compact' : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === 'compact' || saved === 'comfortable') {
        setDensityState(saved);
      }
    } catch {
      // ignore
    }
  }, [storageKey]);

  const setDensity = useCallback(
    (next) => {
      const normalized = next === 'compact' ? 'compact' : 'comfortable';
      setDensityState(normalized);
      try {
        localStorage.setItem(storageKey, normalized);
      } catch {
        // ignore
      }
    },
    [storageKey]
  );

  const toggleDensity = useCallback(() => {
    setDensity(density === 'comfortable' ? 'compact' : 'comfortable');
  }, [density, setDensity]);

  return (
    <DensityContext.Provider value={{ density, setDensity, toggleDensity, isCompact: density === 'compact' }}>
      {children}
    </DensityContext.Provider>
  );
}

export function useDensity() {
  const ctx = useContext(DensityContext);
  if (!ctx) {
    return { density: 'comfortable', setDensity: () => {}, toggleDensity: () => {}, isCompact: false };
  }
  return ctx;
}
