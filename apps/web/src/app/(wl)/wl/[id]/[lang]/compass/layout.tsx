import type { ReactNode } from 'react';

import { requireTab } from '../../../../_lib/tabs';

/**
 * Gate: a section the Space hides is the white-label 404. The Space names this
 * screen `context`; the tab and the URL are `compass` (see `tabOfScreen`).
 */
export default async function WhiteLabelCompassLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  await requireTab(params, 'compass');
  return <>{children}</>;
}
