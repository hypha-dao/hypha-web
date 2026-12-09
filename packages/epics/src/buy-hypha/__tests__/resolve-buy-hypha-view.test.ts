import { describe, expect, it, vi } from 'vitest';
import { BUY_HYPHA_PREVIEW_EUR_ACCOUNT } from '../buy-hypha-fixtures';
import { resolveBuyHyphaView } from '../buy-hypha-view';

const onSignIn = vi.fn();
const onSentTransfer = vi.fn();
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
    submitting: false,
    submitError: null,
    onSignIn,
    onSentTransfer,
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
    expect(view.transferReference).toBe('HYPHA-K7M2Q9NX');
  });

  it('shows received when the purchase record says so', () => {
    expect(
      resolveBuyHyphaView(baseInput({ purchaseStatus: 'received' })).kind,
    ).toBe('received');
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
    expect(
      resolveBuyHyphaView(
        baseInput({ accountsLoading: true, bankAccounts: [] }),
      ).kind,
    ).toBe('loading');
  });

  it('shows unavailable when bank details cannot be loaded', () => {
    const retry = vi.fn();
    expect(
      resolveBuyHyphaView(baseInput({ spaceSlug: null, bankAccounts: [] }))
        .kind,
    ).toBe('unavailable');
    const errored = resolveBuyHyphaView(
      baseInput({ accountsError: true, bankAccounts: [], onRetry: retry }),
    );
    expect(errored.kind).toBe('unavailable');
    if (errored.kind !== 'unavailable') return;
    errored.onRetry();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
