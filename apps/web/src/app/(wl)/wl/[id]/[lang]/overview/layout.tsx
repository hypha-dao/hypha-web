import type { ReactNode } from 'react';

import { requireTab } from '../../../../_lib/tabs';

/** Gate: a section the Space hides is the white-label 404. */
export default async function WhiteLabelOverviewLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  await requireTab(params, 'overview');
  return <>{children}</>;
}
