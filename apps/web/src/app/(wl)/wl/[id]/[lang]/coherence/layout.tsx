import type { ReactNode } from 'react';

import { requireTab } from '../../../../_lib/tabs';

/**
 * Signals with an overlay slot, as Agreements: the create form is a parallel
 * `@aside` route drawn over the section (which stays mounted behind it).
 */
export default async function WhiteLabelCoherenceLayout({
  children,
  aside,
  params,
}: {
  children: ReactNode;
  aside: ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  await requireTab(params, 'coherence');
  return (
    <>
      {children}
      {aside}
    </>
  );
}
