'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import {
  APP_NAV_COUNT_KEY,
  noteSpaceScreenVisit,
} from '@hypha-platform/epics/app-nav';

export function AppNavigationSessionCounter() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.sessionStorage.getItem(APP_NAV_COUNT_KEY);
      let next = 0;
      if (raw === null) {
        window.sessionStorage.setItem(APP_NAV_COUNT_KEY, '0');
      } else {
        const current = Number.parseInt(raw, 10);
        next = Number.isFinite(current) ? current + 1 : 1;
        window.sessionStorage.setItem(APP_NAV_COUNT_KEY, String(next));
      }
      noteSpaceScreenVisit(pathname);
    } catch {
      // Ignore storage failures (private mode / blocked storage) and keep navigation functional.
    }
  }, [pathname]);

  return null;
}
