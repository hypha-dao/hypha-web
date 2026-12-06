import type { ReactNode } from 'react';

import { requireTab } from '../../../../_lib/tabs';

/**
 * Agreements with an overlay slot, as in the main app: the proposal detail is a
 * parallel `@aside` route drawn over the list (which stays mounted behind it).
 */
export default async function WhiteLabelAgreementsLayout({
  children,
  aside,
  params,
}: {
  children: ReactNode;
  aside: ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  await requireTab(params, 'agreements');
  return (
    <>
      {children}
      {aside}
    </>
  );
}
