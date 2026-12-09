import { describe, expect, it, vi } from 'vitest';
import { BUY_HYPHA_PREVIEW_EUR_ACCOUNT } from '../buy-hypha-fixtures';
import { resolveBuyHyphaView } from '../buy-hypha-view';

const onSignIn = vi.fn();
const onAmountChange = vi.fn();
const onCurrencyChange = vi.fn();
const onSentTransfer = vi.fn();

function baseInput(
  overrides: Partial<Parameters<typeof resolveBuyHyphaView>[0]> = {},
) {
  return {
    isAuthLoading: false,
    isAuthenticated: true,
    address: '0xA11CE00000000000000000000000000000000B0B',
    spaceSlug: 'hypha-platform',
    accountsLoading: false,
    accountsError: false,
    bankAccounts: [BUY_HYPHA_PREVIEW_EUR_ACCOUNT],
    purchaseStatus: null,
    purchaseWallet: '0xA11CE00000000000000000000000000000000B0B',
    purchaseReference: 'HYPHA-K7M2Q9NX',
    amount: '15000',
    currency: 'eur' as const,
    submitting: false,
    submitError: null,
    onSignIn,
    onAmountChange,
    onCurrencyChange,
    onSentTransfer,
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
    const view = resolveBuyHyphaView(baseInput());
    expect(view.kind).toBe('bank');
    if (view.kind !== 'bank') return;
    expect(view.transferReference).toBe('HYPHA-K7M2Q9NX');
    expect(view.accounts).toEqual([BUY_HYPHA_PREVIEW_EUR_ACCOUNT]);
  });

  it('shows pending after the investor submits the transfer', () => {
    const view = resolveBuyHyphaView(baseInput({ purchaseStatus: 'pending' }));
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

  it('shows unavailable when bank details cannot be loaded', () => {
    expect(
      resolveBuyHyphaView(baseInput({ spaceSlug: null, bankAccounts: [] }))
        .kind,
    ).toBe('unavailable');
    expect(
      resolveBuyHyphaView(baseInput({ accountsError: true, bankAccounts: [] }))
        .kind,
    ).toBe('unavailable');
  });
});
