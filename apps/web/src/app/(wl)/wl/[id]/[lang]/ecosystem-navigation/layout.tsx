import type { ReactNode } from 'react';

import { requireTab } from '../../../../_lib/tabs';

/** Gate: a section the Space hides is the white-label 404. */
export default async function WhiteLabelEcosystemNavigationLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  await requireTab(params, 'ecosystem-navigation');
  return <>{children}</>;
}
