'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import {
  APP_LAYOUT_QUERY_KEY,
  parseAppLayoutQueryParam,
  writeAppLayoutMode,
} from './app-layout-mode';

/**
 * Reads `?layout=focus|expanded|complete`, saves that choice, then strips the
 * param so a refresh does not keep re-applying it. Invite links use Focus.
 */
export function ApplyAppLayoutFromQuery() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const appliedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const raw = searchParams.get(APP_LAYOUT_QUERY_KEY);
    const mode = parseAppLayoutQueryParam(raw);
    if (!mode) {
      appliedKeyRef.current = null;
      return;
    }
    const applyKey = `${pathname}|${mode}|${raw}`;
    if (appliedKeyRef.current === applyKey) return;
    appliedKeyRef.current = applyKey;

    writeAppLayoutMode(mode);

    const next = new URLSearchParams(searchParams.toString());
    next.delete(APP_LAYOUT_QUERY_KEY);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

  return null;
}
