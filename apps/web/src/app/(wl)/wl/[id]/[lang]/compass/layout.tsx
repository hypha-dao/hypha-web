import type { ReactNode } from 'react';

import { requireTab } from '../../../../_lib/tabs';

/**
 * Gate: a section the Space hides is the white-label 404. The Space names this
 * screen `context`; the tab and the URL are `compass` (see `tabOfScreen`).
 * The ratify proposal is a parallel `@aside` route drawn over the sections
 * (which stay mounted behind it), as in the main app.
 */
export default async function WhiteLabelCompassLayout({
  children,
  aside,
  params,
}: {
  children: ReactNode;
  aside: ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  await requireTab(params, 'compass');
  return (
    <>
      {children}
      {aside}
    </>
  );
}
