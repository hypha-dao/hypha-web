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
  // The tab check first: without login the list has no wallet, so a landing
  // request is sent to the first tab, and any other request is the 404.
  await requireTab(params, 'wallet');
  await requireLoginHost();
  return <>{children}</>;
}
