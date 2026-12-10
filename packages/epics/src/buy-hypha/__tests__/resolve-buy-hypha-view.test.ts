import { describe, expect, it, vi } from 'vitest';
import { BUY_HYPHA_PREVIEW_EUR_ACCOUNT } from '../buy-hypha-fixtures';
import { resolveBuyHyphaView } from '../buy-hypha-view';

const onSignIn = vi.fn();
const onSentTransfer = vi.fn();
const onInvestAgain = vi.fn();
const onRetry = vi.fn();

function baseInput(
  overrides: Partial<Parameters<typeof resolveBuyHyphaView>[0]> = {},
) {
  return {
    isAuthLoading: false,
    isAuthenticated: true,
    spaceSlug: 'hypha-platform',
    accountsLoading: false,
    accountsError: false,
    bankAccounts: [BUY_HYPHA_PREVIEW_EUR_ACCOUNT],
    purchaseLoading: false,
    purchaseError: false,
    purchaseStatus: null as 'pending' | 'received' | null,
    purchaseSubmitted: false,
    purchaseWallet: '0xA11CE00000000000000000000000000000000B0B',
    purchaseReference: 'HYPHA-K7M2Q9NX',
    purchaseIntendedAmount: '10000.00',
    purchaseIntendedCurrency: 'usd',
    purchaseIntendedHyphaAmount: '40000.00',
    walletHref: '/en/my-wallet',
    investingAgain: false,
    submitting: false,
    submitError: null,
    onSignIn,
    onSentTransfer,
    onInvestAgain,
    onRetry,
    ...overrides,
  };
}

describe('resolveBuyHyphaView', () => {
  it('asks a signed-out visitor to sign in', () => {
    expect(
      resolveBuyHyphaView(baseInput({ isAuthenticated: false })).kind,
    ).toBe('signed-out');
  });

  it('shows bank details once the Hypha account is loaded', () => {
    const view = resolveBuyHyphaView(
      baseInput({ purchaseStatus: 'pending', purchaseSubmitted: false }),
    );
    expect(view.kind).toBe('bank');
    if (view.kind !== 'bank') return;
    expect(view.transferReference).toBe('HYPHA-K7M2Q9NX');
    expect(view.accounts).toEqual([BUY_HYPHA_PREVIEW_EUR_ACCOUNT]);
  });

  it('shows pending after the investor submits the transfer', () => {
    const view = resolveBuyHyphaView(
      baseInput({ purchaseStatus: 'pending', purchaseSubmitted: true }),
    );
    expect(view.kind).toBe('pending');
    if (view.kind !== 'pending') return;
    expect(view.walletAddress).toBe(
      '0xA11CE00000000000000000000000000000000B0B',
    );
    expect(view.walletHref).toBe('/en/my-wallet');
    view.onInvestAgain();
    expect(onInvestAgain).toHaveBeenCalledTimes(1);
  });

  it('returns to the transfer step with the same reference when investing again', () => {
    const view = resolveBuyHyphaView(
      baseInput({
        purchaseStatus: 'pending',
        purchaseSubmitted: true,
        investingAgain: true,
      }),
    );
    expect(view.kind).toBe('bank');
    if (view.kind !== 'bank') return;
    expect(view.transferReference).toBe('HYPHA-K7M2Q9NX');
  });

  it('shows the thank-you step on an optimistic submit before the row is pending', () => {
    const view = resolveBuyHyphaView(
      baseInput({ purchaseStatus: null, purchaseSubmitted: true }),
    );
    expect(view.kind).toBe('pending');
  });

  it('shows received when the purchase record says so', () => {
    const view = resolveBuyHyphaView(baseInput({ purchaseStatus: 'received' }));
    expect(view.kind).toBe('received');
    if (view.kind !== 'received') return;
    expect(view.walletHref).toBe('/en/my-wallet');
  });

  it('shows a fresh calculator for a new pending purchase after a received one', () => {
    const view = resolveBuyHyphaView(
      baseInput({
        purchaseStatus: 'pending',
        purchaseSubmitted: false,
        purchaseWallet: '',
        purchaseIntendedAmount: null,
        purchaseIntendedCurrency: null,
        purchaseIntendedHyphaAmount: null,
        purchaseReference: 'HYPHA-FRESHREF',
      }),
    );
    expect(view.kind).toBe('bank');
    if (view.kind !== 'bank') return;
    expect(view.transferReference).toBe('HYPHA-FRESHREF');
  });

  it('keeps the signed-in layout while the account is preparing', () => {
    expect(
      resolveBuyHyphaView(
        baseInput({
          purchaseLoading: true,
          purchaseReference: '',
          bankAccounts: [],
        }),
      ).kind,
    ).toBe('loading');
  });

  it('loads bank instructions in place without leaving the quote pair', () => {
    const view = resolveBuyHyphaView(
      baseInput({ accountsLoading: true, bankAccounts: [] }),
    );
    expect(view.kind).toBe('bank');
    if (view.kind !== 'bank') return;
    expect(view.bankLoading).toBe(true);
    expect(view.bankUnavailable).toBe(false);
  });

  it('keeps the quote pair when bank details cannot be loaded', () => {
    const retry = vi.fn();
    const missingSpace = resolveBuyHyphaView(
      baseInput({ spaceSlug: null, bankAccounts: [] }),
    );
    expect(missingSpace.kind).toBe('bank');
    if (missingSpace.kind === 'bank') {
      expect(missingSpace.bankUnavailable).toBe(true);
    }
    const errored = resolveBuyHyphaView(
      baseInput({ accountsError: true, bankAccounts: [], onRetry: retry }),
    );
    expect(errored.kind).toBe('bank');
    if (errored.kind !== 'bank') return;
    expect(errored.bankUnavailable).toBe(true);
    expect(errored.accounts).toEqual([]);
    errored.onRetry?.();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('treats a purchase load failure as no existing purchase', () => {
    const view = resolveBuyHyphaView(
      baseInput({
        purchaseError: true,
        purchaseReference: '',
        purchaseStatus: null,
      }),
    );
    expect(view.kind).toBe('bank');
    if (view.kind !== 'bank') return;
    expect(view.bankUnavailable).toBe(false);
    expect(view.transferReference).toBe('');
  });
});
