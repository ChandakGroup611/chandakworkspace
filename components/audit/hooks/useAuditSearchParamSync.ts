'use client';

import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/**
 * Syncs an Audit Lens URL query parameter (e.g. ?tab=LAND_JDA or ?mode=KRA_SCOPE)
 * into local sub-view state whenever the user clicks a deep link in the sidebar,
 * resetting cleanly to defaultValue when the parameter is omitted.
 */
export function useAuditSearchParamSync<T extends string>(
  paramName: string,
  validValues: readonly T[],
  onChange: (value: T) => void,
  defaultValue?: T
) {
  const searchParams = useSearchParams();
  const rawValue = searchParams?.get(paramName) ?? null;

  useEffect(() => {
    if (rawValue && (validValues as readonly string[]).includes(rawValue)) {
      onChange(rawValue as T);
    } else if (rawValue === null && defaultValue !== undefined) {
      onChange(defaultValue);
    }
  }, [rawValue, validValues, onChange, defaultValue]);
}

/**
 * Returns a callback that updates both local sub-tab state and the URL query string
 * so Sidebar active highlights remain synchronized with in-page sub-tab clicks.
 */
export function useAuditUrlSubTab<T extends string>(
  paramName: string,
  defaultValue: NoInfer<T>,
  onChange: React.Dispatch<React.SetStateAction<T>>
): (nextValue: T) => void;
export function useAuditUrlSubTab<T extends string>(
  paramName: string,
  defaultValue: NoInfer<T>,
  onChange: (value: T) => void
): (nextValue: T) => void;
export function useAuditUrlSubTab<T extends string>(
  paramName: string,
  defaultValue: NoInfer<T>,
  onChange: (value: T) => void
) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return (nextValue: T) => {
    onChange(nextValue);
    const params = new URLSearchParams(searchParams?.toString() || '');
    if (nextValue === defaultValue) {
      params.delete(paramName);
    } else {
      params.set(paramName, nextValue);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
}
