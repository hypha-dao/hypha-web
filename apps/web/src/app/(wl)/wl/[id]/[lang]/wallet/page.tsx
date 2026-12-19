import { SpaceTabAccessWrapper } from '@hypha-platform/epics';

import {
  getWhiteLabelSpace,
  type WhiteLabelPageProps,
} from '../../../../_lib/space';
import { WhiteLabelWalletSection } from './wallet-section-client';

/**
 * The Space's Wallet: the visitor's balances of the tokens this Space issued,
 * the funds total, and for an energy Space the bill and the treasury address
 * with its QR. The visitor's own data, read through the signed-in routes,
 * which answer only for that person on a host.
 *
 * Read-only unless the host's client lists `wallet` (and its kill switch is
 * not set): then Send and Withdraw to an address and Pay to the treasury are
 * offered, signed by the visitor's own wallet, which must be the wallet on
 * their profile. Never Add funds, bank flows or the directory of recipients.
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
