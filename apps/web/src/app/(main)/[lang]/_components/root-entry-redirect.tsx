'use client';

import { useLayoutEffect } from 'react';
import { useRouter } from 'next/navigation';
import { rootEntryPath } from '@hypha-platform/epics';

/**
 * `app.hypha.earth` and `/{lang}` only. Opens the last space the member
 * actually opened, or Network when there is none.
 */
export function RootEntryRedirect({ lang }: { lang: string }) {
  const router = useRouter();

  useLayoutEffect(() => {
    router.replace(rootEntryPath(lang));
  }, [lang, router]);

  return null;
}
