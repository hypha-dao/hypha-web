'use client';

import {
  BuyHyphaCheckout,
  type BuyHyphaCheckoutView,
} from './buy-hypha-checkout';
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
    case 'bank':
      return {
        kind: 'bank',
        accounts: [...BUY_HYPHA_PREVIEW_ACCOUNTS],
        transferReference: BUY_HYPHA_PREVIEW_PURCHASE.transferReference ?? '',
        submitting: false,
        submitError: null,
        onSentTransfer: noop,
      };
    case 'pending':
      return {
        kind: 'pending',
        walletAddress: BUY_HYPHA_PREVIEW_WALLET,
        transferReference: BUY_HYPHA_PREVIEW_PURCHASE.transferReference ?? '',
      };
    case 'received':
      return {
        kind: 'received',
        walletAddress: BUY_HYPHA_PREVIEW_WALLET,
        transferReference: BUY_HYPHA_PREVIEW_PURCHASE.transferReference ?? '',
      };
    case 'unavailable':
      return { kind: 'unavailable' };
  }
}

/** Local visual review only. Not used by the production buy route. */
export function BuyHyphaPreview({ state }: { state: BuyHyphaPreviewState }) {
  return <BuyHyphaCheckout view={previewView(state)} />;
}
