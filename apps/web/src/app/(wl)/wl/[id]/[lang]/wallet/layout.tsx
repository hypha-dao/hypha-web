import type { ReactNode } from 'react';

import { requireLoginHost } from '@web/lib/white-label/require-login';
import { requireTab } from '../../../../_lib/tabs';

/**
 * Gate, on the server: the Wallet reads the signed-in visitor's own balances,
 * so it is served on a host with login only (a read-only host and the frame get
 * the white-label 404), and not when the Space hides the screen.
 */
export default async function WhiteLabelWalletLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  await requireLoginHost();
  await requireTab(params, 'wallet');
  return <>{children}</>;
}
