import type { ReactNode } from 'react';

import { requireTab } from '../../../../_lib/tabs';

/**
 * Gate: a section the Space hides is the white-label 404. Covers the list and
 * the quest detail pages under it.
 */
export default async function WhiteLabelQuestsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  await requireTab(params, 'quests');
  return <>{children}</>;
}
