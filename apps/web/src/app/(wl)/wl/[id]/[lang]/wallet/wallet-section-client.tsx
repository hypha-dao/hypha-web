'use client';

import { SpaceMemberWallet } from '@hypha-platform/epics';

/**
 * Client side of the Wallet page: the shared wallet, read-only. Its on-chain
 * transfers come back where the host's capabilities list `wallet`.
 */
export function WhiteLabelWalletSection({
  lang,
  spaceSlug,
}: {
  lang: string;
  spaceSlug: string;
}) {
  return <SpaceMemberWallet readOnly lang={lang} spaceSlug={spaceSlug} />;
}
