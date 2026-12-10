'use client';

import {
  BuyHyphaCheckout,
  type BuyHyphaCheckoutView,
} from './buy-hypha-checkout';
import type { InvestorPortalSpace } from './buy-hypha-banner';
import {
  BUY_HYPHA_PREVIEW_ACCOUNTS,
  BUY_HYPHA_PREVIEW_PURCHASE,
  BUY_HYPHA_PREVIEW_WALLET,
} from './buy-hypha-fixtures';
import type { BuyHyphaPreviewState } from './buy-hypha-preview-states';

const noop = () => undefined;

function previewView(state: BuyHyphaPreviewState): BuyHyphaCheckoutView {
  switch (state) {
    case 'signed-out':
      return { kind: 'signed-out', onSignIn: noop };
    case 'loading':
      return { kind: 'loading' };
    case 'bank':
      return {
        kind: 'bank',
        accounts: [...BUY_HYPHA_PREVIEW_ACCOUNTS],
        transferReference: BUY_HYPHA_PREVIEW_PURCHASE.transferReference ?? '',
        submitting: false,
        submitError: null,
        onSentTransfer: noop,
        eurUsdRate: 1.08,
      };
    case 'pending':
      return {
        kind: 'pending',
        walletAddress: BUY_HYPHA_PREVIEW_WALLET,
        walletHref: '/en/my-wallet',
        onInvestAgain: noop,
      };
    case 'received':
      return {
        kind: 'received',
        walletAddress: BUY_HYPHA_PREVIEW_WALLET,
        walletHref: '/en/my-wallet',
        onInvestAgain: noop,
      };
    case 'unavailable':
      return {
        kind: 'bank',
        accounts: [],
        transferReference: BUY_HYPHA_PREVIEW_PURCHASE.transferReference ?? '',
        submitting: false,
        submitError: null,
        onSentTransfer: noop,
        eurUsdRate: 1.08,
        bankUnavailable: true,
        onRetry: noop,
      };
  }
}

/** Local visual review only. Not used by the production buy route. */
export function BuyHyphaPreview({
  state,
  space,
}: {
  state: BuyHyphaPreviewState;
  space?: InvestorPortalSpace | null;
}) {
  return <BuyHyphaCheckout view={previewView(state)} space={space} />;
}
