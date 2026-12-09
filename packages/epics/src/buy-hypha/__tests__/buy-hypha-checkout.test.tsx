// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BuyHyphaCheckout } from '../buy-hypha-checkout';
import {
  BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
  BUY_HYPHA_PREVIEW_USD_ACCOUNT,
} from '../buy-hypha-fixtures';

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (namespace: string) => {
    const messages: Record<string, Record<string, string>> = {
      BuyHypha: {
        headline: 'Buy HYPHA',
        tagline:
          'Pay by bank transfer. After we receive it, HYPHA is sent to your wallet.',
        hypha: 'HYPHA',
        price: '1 HYPHA = {price}',
        bankLoading: 'Loading bank details…',
        bankUnavailable: 'Bank details are not available right now.',
        reference: 'Transfer reference',
        referenceHint: 'Include this exact reference on your transfer.',
        anyAmount: 'Send any amount.',
        sentTransfer: "I've sent the transfer",
        submitting: 'Saving…',
        preparing: 'Preparing your account…',
        pendingTitle: 'Transfer submitted',
        pendingBody:
          "We'll confirm receipt, then HYPHA is sent to your wallet.",
        walletAddress: 'Your wallet',
        receivedTitle: 'Transfer received',
        receivedBody: 'HYPHA will be sent to your wallet.',
        thankYou: 'Thank you.',
        error: 'Something went wrong. Try again.',
        noWallet: 'Your account needs a wallet.',
        howItWorks: 'How it works',
        whatYouGet: 'What you get',
        whatYouGetBody:
          'HYPHA is sent to your wallet after we receive your transfer.',
        stepSignIn: 'Sign in',
        stepTransfer: 'Transfer',
        stepConfirm: 'Confirmation',
        stepSignInBody: 'Sign in with your Hypha account.',
        stepTransferBody: 'Send any amount with your unique reference.',
        stepConfirmBody: 'We confirm receipt, then send HYPHA to your wallet.',
        railEur: 'EUR · SEPA',
        railUsd: 'USD · ACH',
        timelineSignedIn: 'Signed in',
        timelineSent: 'Transfer sent',
        timelineReceived: 'Received',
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
    hideShareButton,
    hideTreasuryDestination,
  }: {
    account: {
      depositInstructions: { iban?: string; bank_account_number?: string };
    };
    hideShareButton?: boolean;
    hideTreasuryDestination?: boolean;
  }) => (
    <div>
      {account.depositInstructions.iban
        ? `IBAN ${account.depositInstructions.iban}`
        : `ACH ${account.depositInstructions.bank_account_number}`}
      {hideShareButton ? null : (
        <button type="button">COPY INSTRUCTIONS</button>
      )}
      {hideTreasuryDestination ? null : <p>Treasury destination</p>}
    </div>
  ),
}));

vi.mock('../../banking/components/inline-copy-row', () => ({
  InlineCopyRow: ({ label, value }: { label?: string; value: string }) => (
    <div>{label ? `${label}: ${value}` : value}</div>
  ),
}));

vi.mock('@hypha-platform/ui', async () => {
  const React = await import('react');
  const TabsContext = React.createContext('va-preview-eur');
  return {
    Button: ({
      children,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button {...props}>{children}</button>
    ),
    Image: (props: React.ImgHTMLAttributes<HTMLImageElement>) =>
      React.createElement('img', { alt: '', ...props }),
    Tabs: ({
      children,
      defaultValue,
    }: {
      children: React.ReactNode;
      defaultValue?: string;
    }) => (
      <TabsContext.Provider value={defaultValue ?? ''}>
        <div>{children}</div>
      </TabsContext.Provider>
    ),
    TabsList: ({ children }: { children: React.ReactNode }) => (
      <div role="tablist">{children}</div>
    ),
    TabsTrigger: ({
      children,
      value,
    }: {
      children: React.ReactNode;
      value: string;
    }) => (
      <button type="button" role="tab">
        {children}
        <span className="sr-only">{value}</span>
      </button>
    ),
    TabsContent: ({
      children,
      value,
    }: {
      children: React.ReactNode;
      value: string;
    }) => {
      const active = React.useContext(TabsContext);
      return active === value ? <div>{children}</div> : null;
    },
  };
});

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
    expect(
      screen.getByText(
        'Pay by bank transfer. After we receive it, HYPHA is sent to your wallet.',
      ),
    ).toBeTruthy();
  });

  it('shows both rails, the reference, and hides bulk copy and treasury', () => {
    render(
      <BuyHyphaCheckout
        view={{
          kind: 'bank',
          accounts: [
            BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
            BUY_HYPHA_PREVIEW_USD_ACCOUNT,
          ],
          transferReference: 'HYPHA-K7M2Q9NX',
          submitting: false,
          submitError: null,
          onSentTransfer: vi.fn(),
        }}
      />,
    );
    expect(screen.getByText('IBAN LU204080000025759864')).toBeTruthy();
    expect(screen.getByText('HYPHA-K7M2Q9NX')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /EUR · SEPA/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /USD · ACH/ })).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'COPY INSTRUCTIONS' }),
    ).toBeNull();
    expect(screen.queryByText('Treasury destination')).toBeNull();
    expect(screen.queryByLabelText('Amount')).toBeNull();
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
    expect(screen.getByText('Transfer reference: HYPHA-K7M2Q9NX')).toBeTruthy();
  });

  it('shows the received success state', () => {
    render(
      <BuyHyphaCheckout
        view={{
          kind: 'received',
          walletAddress: '0xA11CE00000000000000000000000000000000B0B',
          transferReference: 'HYPHA-K7M2Q9NX',
        }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Transfer received' }),
    ).toBeTruthy();
    expect(screen.getByText('Thank you.')).toBeTruthy();
  });

  it('shows the unavailable error', () => {
    render(<BuyHyphaCheckout view={{ kind: 'unavailable' }} />);
    expect(screen.getByRole('alert').textContent).toBe(
      'Bank details are not available right now.',
    );
  });
});
