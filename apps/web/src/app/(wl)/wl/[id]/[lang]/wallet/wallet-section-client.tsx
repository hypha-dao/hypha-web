'use client';

import { SpaceMemberWallet } from '@hypha-platform/epics';

/** Client side of the Wallet page: the shared wallet without its actions. */
export function WhiteLabelWalletSection({
  lang,
  spaceSlug,
}: {
  lang: string;
  spaceSlug: string;
}) {
  return <SpaceMemberWallet readOnly lang={lang} spaceSlug={spaceSlug} />;
}
