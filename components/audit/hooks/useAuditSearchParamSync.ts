'use client';

import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Syncs an Audit Lens URL query parameter (e.g. ?tab=LAND_JDA or ?mode=KRA_SCOPE)
 * into local sub-view state whenever the user clicks a deep link in the sidebar.
 */
export function useAuditSearchParamSync<T extends string>(
  paramName: string,
  validValues: readonly T[],
  onChange: (value: T) => void
) {
  const searchParams = useSearchParams();
  const rawValue = searchParams?.get(paramName) ?? null;

  useEffect(() => {
    if (rawValue && (validValues as readonly string[]).includes(rawValue)) {
      onChange(rawValue as T);
    }
  }, [rawValue, validValues, onChange]);
}
