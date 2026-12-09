// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BuyHyphaCheckout } from '../buy-hypha-checkout';
import { BUY_HYPHA_PREVIEW_EUR_ACCOUNT } from '../buy-hypha-fixtures';

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (namespace: string) => {
    const messages: Record<string, Record<string, string>> = {
      BuyHypha: {
        headline: 'Buy HYPHA',
        youPay: 'Amount',
        youReceive: 'You receive',
        hypha: 'HYPHA',
        price: '1 HYPHA = {price}',
        bankLoading: 'Loading bank details…',
        bankUnavailable: 'Bank details are not available right now.',
        reference: 'Transfer reference',
        sentTransfer: "I've sent the transfer",
        submitting: 'Saving…',
        preparing: 'Preparing your account…',
        pendingTitle: 'Transfer submitted',
        pendingBody:
          "We'll confirm receipt, then HYPHA is sent to your account.",
        walletAddress: 'Your wallet',
        receivedTitle: 'Transfer received',
        receivedBody: 'HYPHA will be sent to your account.',
        error: 'Something went wrong. Try again.',
        bankToAccount: 'Send {amount}.',
      },
      Navigation: {
        signIn: 'Sign in',
      },
    };
    return (key: string, values?: Record<string, string>) => {
      const template = messages[namespace]?.[key] ?? key;
      if (!values) return template;
      return Object.entries(values).reduce(
        (text, [name, value]) => text.replace(`{${name}}`, value),
        template,
      );
    };
  },
}));

vi.mock('../../banking/components/deposit-instructions-fields', () => ({
  DepositInstructionsPanel: ({
    account,
  }: {
    account: { depositInstructions: { iban?: string } };
  }) => <div>IBAN {account.depositInstructions.iban}</div>,
}));

vi.mock('../../banking/components/inline-copy-row', () => ({
  InlineCopyRow: ({ label, value }: { label?: string; value: string }) => (
    <div>
      {label}: {value}
    </div>
  ),
}));

afterEach(() => {
  cleanup();
});

describe('BuyHyphaCheckout', () => {
  it('shows a sign-in CTA when signed out', () => {
    render(
      <BuyHyphaCheckout view={{ kind: 'signed-out', onSignIn: vi.fn() }} />,
    );
    expect(screen.getByRole('heading', { name: 'Buy HYPHA' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('shows bank details and the sent-transfer action', () => {
    render(
      <BuyHyphaCheckout
        view={{
          kind: 'bank',
          amount: '15000',
          currency: 'eur',
          accounts: [BUY_HYPHA_PREVIEW_EUR_ACCOUNT],
          transferReference: 'HYPHA-K7M2Q9NX',
          submitting: false,
          submitError: null,
          onAmountChange: vi.fn(),
          onCurrencyChange: vi.fn(),
          onSentTransfer: vi.fn(),
        }}
      />,
    );
    expect(screen.getByText('IBAN LU204080000025759864')).toBeTruthy();
    expect(screen.getByText('Transfer reference: HYPHA-K7M2Q9NX')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    ).toBeTruthy();
  });

  it('shows the pending confirmation and wallet', () => {
    render(
      <BuyHyphaCheckout
        view={{
          kind: 'pending',
          walletAddress: '0xA11CE00000000000000000000000000000000B0B',
          transferReference: 'HYPHA-K7M2Q9NX',
        }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Transfer submitted' }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Your wallet: 0xA11CE00000000000000000000000000000000B0B',
      ),
    ).toBeTruthy();
  });

  it('shows the received success state', () => {
    render(
      <BuyHyphaCheckout
        view={{
          kind: 'received',
          walletAddress: '0xA11CE00000000000000000000000000000000B0B',
        }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Transfer received' }),
    ).toBeTruthy();
  });

  it('shows the unavailable error', () => {
    render(<BuyHyphaCheckout view={{ kind: 'unavailable' }} />);
    expect(screen.getByRole('alert').textContent).toBe(
      'Bank details are not available right now.',
    );
  });
});
