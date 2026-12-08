import { SpaceTabAccessWrapper } from '@hypha-platform/epics';

import {
  getWhiteLabelSpace,
  type WhiteLabelPageProps,
} from '../../../../_lib/space';
import { WhiteLabelWalletSection } from './wallet-section-client';

/**
 * The Space's Wallet, read-only: the visitor's balances of the tokens this
 * Space issued, the funds total, and for an energy Space the bill and the
 * treasury address with its QR. No Add funds, Send, Withdraw or Pay, and none
 * of the hooks behind them. The visitor's own data, read through the signed-in
 * routes, which answer only for that person on a host.
 */
export default async function WhiteLabelWalletPage(props: WhiteLabelPageProps) {
  const { id: slug, lang } = await props.params;
  const space = await getWhiteLabelSpace(slug);

  return (
    <SpaceTabAccessWrapper
      spaceId={space.web3SpaceId ?? undefined}
      spaceSlug={slug}
    >
      <div className="flex flex-col gap-4 py-4">
        <WhiteLabelWalletSection lang={lang} spaceSlug={slug} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
