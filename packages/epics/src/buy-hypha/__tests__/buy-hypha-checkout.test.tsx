// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
        headline: 'Investor Portal',
        tagline:
          'A simple way to invest in Hypha by bank transfer. Once your transfer arrives, HYPHA is sent to your wallet.',
        hypha: 'HYPHA',
        price: '{count}\u00a0{token} = {price}',
        bankLoading: 'Loading bank details…',
        bankUnavailable: 'Bank details are not available right now.',
        retry: 'Retry',
        amount: 'Amount',
        youInvest: 'You invest',
        youReceive: 'You receive',
        eurHyphaLater: 'HYPHA is calculated from the amount we receive.',
        eurUsdRate: '1 EUR = {rate} USD · ECB',
        intendedAmount: 'Your investment',
        invalidAmount: 'Enter an amount.',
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
        thankYou: 'Thank you!',
        depositToAddress:
          "Your HYPHA will be sent to {shortAddress} within 24 hours. Once it arrives, you'll find it in your wallet.",
        depositToAccount:
          "Your HYPHA will be sent within 24 hours. Once it arrives, you'll find it in your wallet.",
        viewWallet: 'View your wallet',
        investAgain: 'Invest again',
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

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('../../banking/components/inline-copy-row', () => ({
  InlineCopyRow: ({ label, value }: { label?: string; value: string }) => (
    <div>{label ? `${label}: ${value}` : value}</div>
  ),
}));

vi.mock('@hypha-platform/ui', async () => {
  const React = await import('react');
  const TabsContext = React.createContext({
    value: 'va-preview-eur',
    onValueChange: (_value: string) => undefined,
  });
  return {
    Button: ({
      children,
      asChild,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      asChild?: boolean;
    }) => (asChild ? <>{children}</> : <button {...props}>{children}</button>),
    Image: (props: React.ImgHTMLAttributes<HTMLImageElement>) =>
      React.createElement('img', { alt: '', ...props }),
    Input: ({
      rightIcon: _rightIcon,
      leftIcon: _leftIcon,
      rootClassName: _rootClassName,
      ...props
    }: React.InputHTMLAttributes<HTMLInputElement> & {
      rightIcon?: React.ReactNode;
      leftIcon?: React.ReactNode;
      rootClassName?: string;
    }) => <input {...props} />,
    Label: ({
      children,
      ...props
    }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
      <label {...props}>{children}</label>
    ),
    Amount: ({
      value,
      children,
    }: {
      value?: number;
      children?: React.ReactNode;
    }) => (
      <span>
        {value ?? 0} {children}
      </span>
    ),
    Tabs: ({
      children,
      defaultValue,
      value,
      onValueChange,
    }: {
      children: React.ReactNode;
      defaultValue?: string;
      value?: string;
      onValueChange?: (next: string) => void;
    }) => {
      const [internal, setInternal] = React.useState(defaultValue ?? '');
      const current = value ?? internal;
      return (
        <TabsContext.Provider
          value={{
            value: current,
            onValueChange: (next) => {
              setInternal(next);
              onValueChange?.(next);
            },
          }}
        >
          <div>{children}</div>
        </TabsContext.Provider>
      );
    },
    TabsList: ({ children }: { children: React.ReactNode }) => (
      <div role="tablist">{children}</div>
    ),
    TabsTrigger: ({
      children,
      value,
    }: {
      children: React.ReactNode;
      value: string;
    }) => {
      const tabs = React.useContext(TabsContext);
      return (
        <button
          type="button"
          role="tab"
          onClick={() => tabs.onValueChange(value)}
        >
          {children}
          <span className="sr-only">{value}</span>
        </button>
      );
    },
    TabsContent: ({
      children,
      value,
    }: {
      children: React.ReactNode;
      value: string;
    }) => {
      const tabs = React.useContext(TabsContext);
      return tabs.value === value ? <div>{children}</div> : null;
    },
  };
});

afterEach(() => {
  cleanup();
});

describe('BuyHyphaCheckout', () => {
  it('shows a sign-in CTA when signed out', () => {
    render(
      <BuyHyphaCheckout
        view={{ kind: 'signed-out', onSignIn: vi.fn() }}
        space={{
          title: 'Hypha Platform',
          description:
            'Build Anything, Together. The Hypha Platform Space drives a collaborative, use-case-based roadmap and platform enhancements.',
          leadImage:
            'https://bovzk9ehhu.ufs.sh/f/6MiOwFUJuAcoGxIfQLK7x4c73A21VI86MfCESDnomK5h0lwZ',
          logoUrl:
            'https://bovzk9ehhu.ufs.sh/f/6MiOwFUJuAcolf605bNdgRQ15lZ9nPEetG6yAOofIFmBXpwH',
        }}
      />,
    );
    expect(screen.getAllByText('1 HYPHA = $0.25').length).toBeGreaterThan(0);
    expect(screen.getByText('Hypha Platform')).toBeTruthy();
    expect(screen.getByText(/Build Anything, Together/)).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Investor Portal' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(
      screen.getByText(
        'A simple way to invest in Hypha by bank transfer. Once your transfer arrives, HYPHA is sent to your wallet.',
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
    expect(screen.getByLabelText('You invest')).toBeTruthy();
    expect(screen.getByText('You receive')).toBeTruthy();
    expect(screen.getAllByText('1 HYPHA = $0.25').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    ).toBeTruthy();
    expect(
      screen.getByText('Include this exact reference on your transfer.'),
    ).toBeTruthy();
    expect(
      screen.queryByText('Send this amount with your reference.'),
    ).toBeNull();
  });

  it('quotes HYPHA live for EUR and USD and shows a muted 0 when empty', () => {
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
          eurUsdRate: 1.08,
        }}
      />,
    );
    expect(screen.getByText('0')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('You invest'), {
      target: { value: '10000' },
    });
    expect(
      (screen.getByLabelText('You invest') as HTMLInputElement).value,
    ).toBe('10,000');
    expect(screen.getByText('43,200')).toBeTruthy();
    expect(screen.getByText('1 EUR = 1.08 USD · ECB')).toBeTruthy();
    expect(screen.getAllByText('1 HYPHA = $0.25').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: /USD · ACH/ }));
    expect(screen.getByText('40,000')).toBeTruthy();
    expect(screen.queryByText('1 EUR = 1.08 USD · ECB')).toBeNull();
    expect(
      screen.queryByText('HYPHA is calculated from the amount we receive.'),
    ).toBeNull();
  });

  it('falls back on the EUR receive card when the rate is unavailable', () => {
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
          eurUsdRate: null,
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText('You invest'), {
      target: { value: '10000' },
    });
    expect(
      screen.getByText('HYPHA is calculated from the amount we receive.'),
    ).toBeTruthy();
    expect(screen.queryByText('43,200')).toBeNull();
  });

  it('shows the thank-you step after the transfer is marked sent', () => {
    const onInvestAgain = vi.fn();
    render(
      <BuyHyphaCheckout
        view={{
          kind: 'pending',
          walletAddress: '0xA11CE00000000000000000000000000000000B0B',
          walletHref: '/en/my-wallet',
          onInvestAgain,
        }}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Thank you!' })).toBeTruthy();
    expect(
      screen.getByText(
        "Your HYPHA will be sent to 0xA11C…0B0B within 24 hours. Once it arrives, you'll find it in your wallet.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Not yet received')).toBeNull();
    expect(screen.queryByText('Received')).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'View your wallet' })
        .getAttribute('href'),
    ).toBe('/en/my-wallet');
    expect(
      screen.queryByRole('link', { name: 'View your profile' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Invest again' }));
    expect(onInvestAgain).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Transfer submitted')).toBeNull();
    expect(screen.queryByText('HYPHA-K7M2Q9NX')).toBeNull();
  });

  it('shows the same thank-you step when the purchase is already received', () => {
    const onInvestAgain = vi.fn();
    render(
      <BuyHyphaCheckout
        view={{
          kind: 'received',
          walletAddress: '0xA11CE00000000000000000000000000000000B0B',
          walletHref: '/en/my-wallet',
          onInvestAgain,
        }}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Thank you!' })).toBeTruthy();
    expect(
      screen.getByText(
        "Your HYPHA will be sent to 0xA11C…0B0B within 24 hours. Once it arrives, you'll find it in your wallet.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Received')).toBeNull();
    expect(screen.queryByText('Not yet received')).toBeNull();
    expect(screen.queryByText('Transfer received')).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'View your wallet' })
        .getAttribute('href'),
    ).toBe('/en/my-wallet');
  });

  it('keeps the transfer layout while preparing the account', () => {
    render(<BuyHyphaCheckout view={{ kind: 'loading' }} />);
    expect(
      screen.getByRole('heading', { name: 'Investor Portal' }),
    ).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Preparing your account…',
    );
    expect(screen.getByText('What you get')).toBeTruthy();
    expect(screen.getByText('How it works')).toBeTruthy();
    expect(
      document
        .querySelector('[aria-current="step"]')
        ?.closest('li')
        ?.textContent?.includes('Transfer'),
    ).toBe(true);
  });

  it('keeps the transfer layout when bank details are unavailable', () => {
    const onRetry = vi.fn();
    render(<BuyHyphaCheckout view={{ kind: 'unavailable', onRetry }} />);
    expect(
      screen.getByRole('heading', { name: 'Investor Portal' }),
    ).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(
      'Bank details are not available right now.',
    );
    expect(screen.getByText('What you get')).toBeTruthy();
    expect(screen.getByText('How it works')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the quote pair and disables submit when bank instructions fail', () => {
    const onRetry = vi.fn();
    render(
      <BuyHyphaCheckout
        view={{
          kind: 'bank',
          accounts: [],
          transferReference: 'HYPHA-K7M2Q9NX',
          submitting: false,
          submitError: null,
          onSentTransfer: vi.fn(),
          eurUsdRate: 1.08,
          bankUnavailable: true,
          onRetry,
        }}
      />,
    );
    expect(screen.getByLabelText('You invest')).toBeTruthy();
    expect(screen.getByText('You receive')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /EUR · SEPA/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /USD · ACH/ })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(
      'Bank details are not available right now.',
    );
    fireEvent.change(screen.getByLabelText('You invest'), {
      target: { value: '10000' },
    });
    expect(screen.getByText('43,200')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    ).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the typed amount and currency while bank details reload', () => {
    const onRetry = vi.fn();
    const unavailableView = {
      kind: 'bank' as const,
      accounts: [],
      transferReference: 'HYPHA-K7M2Q9NX',
      submitting: false,
      submitError: null,
      onSentTransfer: vi.fn(),
      eurUsdRate: 1.08,
      bankUnavailable: true,
      onRetry,
    };
    const { rerender } = render(<BuyHyphaCheckout view={unavailableView} />);
    fireEvent.change(screen.getByLabelText('You invest'), {
      target: { value: '10000' },
    });
    fireEvent.click(screen.getByRole('tab', { name: /USD · ACH/ }));
    expect(
      (screen.getByLabelText('You invest') as HTMLInputElement).value,
    ).toBe('10,000');
    expect(screen.getByText('USD', { exact: true })).toBeTruthy();
    expect(screen.getByText('40,000')).toBeTruthy();

    rerender(
      <BuyHyphaCheckout
        view={{
          ...unavailableView,
          bankUnavailable: false,
          bankLoading: true,
        }}
      />,
    );

    expect(
      (screen.getByLabelText('You invest') as HTMLInputElement).value,
    ).toBe('10,000');
    expect(screen.getByText('USD', { exact: true })).toBeTruthy();
    expect(screen.getByText('40,000')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Loading bank details…',
    );
    expect(screen.queryByText('Preparing your account…')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('tab', { name: /USD · ACH/ })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    ).toHaveProperty('disabled', true);
  });
});
