"use client";

import { useState, useEffect, useRef, useCallback } from "react";

/**
 * Shared filter persistence hook for all Report and List pages.
 * - Restores saved filters from sessionStorage on mount (preserving filters across
 *   record navigation and "Back to list/report" flows).
 * - Prevents initial default state from overwriting saved sessionStorage before hydration.
 * - Provides a unified `resetFilters()` that clears both React state and sessionStorage.
 */
export function usePersistentFilters<T extends Record<string, any>>(
  storageKey: string,
  defaultFilters: T
) {
  const [filters, setFilters] = useState<T>(defaultFilters);
  const isHydratedRef = useRef(false);
  const defaultsRef = useRef(defaultFilters);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          setFilters((prev) => ({ ...prev, ...parsed }));
        }
      }
    } catch {
      /* ignore storage errors */
    }
    isHydratedRef.current = true;
  }, [storageKey]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(filters));
    } catch {
      /* ignore storage errors */
    }
  }, [storageKey, filters]);

  const updateFilter = useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(defaultsRef.current);
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  return {
    filters,
    setFilters,
    updateFilter,
    resetFilters,
    isHydratedRef,
  };
}
