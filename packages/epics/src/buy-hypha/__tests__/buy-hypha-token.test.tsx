// @vitest-environment jsdom

import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BuyHyphaToken } from '../buy-hypha-token';
import {
  BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
  BUY_HYPHA_PREVIEW_PURCHASE,
  BUY_HYPHA_PREVIEW_USD_ACCOUNT,
} from '../buy-hypha-fixtures';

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

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (namespace: string) => {
    const messages: Record<string, Record<string, string>> = {
      BuyHypha: {
        headline: 'Investor Portal',
        amount: 'Amount',
        youInvest: 'You invest',
        youReceive: 'You receive',
        eurHyphaLater: 'HYPHA is calculated from the amount we receive.',
        eurUsdRate: '1 EUR = {rate} USD · ECB',
        intendedAmount: 'Your investment',
        invalidAmount: 'Enter an amount.',
        tagline:
          'A simple way to invest in Hypha by bank transfer. Once your transfer arrives, HYPHA is sent to your wallet.',
        hypha: 'HYPHA',
        price: '{count}\u00a0{token} = {price}',
        bankLoading: 'Loading bank details…',
        bankUnavailable: 'Bank details are not available right now.',
        retry: 'Retry',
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

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    getAccessToken: async () => 'token',
    user: { id: 'did:privy:buy-hypha-test' },
  }),
}));

vi.mock('../../banking/components/deposit-instructions-fields', () => ({
  DepositInstructionsPanel: () => null,
}));

vi.mock('../../banking/components/inline-copy-row', () => ({
  InlineCopyRow: ({ label, value }: { label?: string; value: string }) => (
    <div>{label ? `${label}: ${value}` : value}</div>
  ),
}));

vi.mock('@hypha-platform/ui', async () => {
  const React = await import('react');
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
    Tabs: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    TabsList: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    TabsTrigger: ({ children }: { children: React.ReactNode }) => (
      <button type="button">{children}</button>
    ),
    TabsContent: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
  };
});

const ACCOUNTS_URL = '/api/v1/spaces/hypha-platform/funding/accounts';
const PURCHASE_URL = '/api/v1/buy/purchase';
const ACCOUNTS_ERROR = { error: 'Failed to fetch bank accounts' };

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function pendingPurchase() {
  return {
    ...BUY_HYPHA_PREVIEW_PURCHASE,
    submittedAt: null,
  };
}

function renderToken() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <BuyHyphaToken spaceSlug="hypha-platform" />
    </SWRConfig>,
  );
}

function accountsFetchCount(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([input]) =>
    String(input).includes(ACCOUNTS_URL),
  ).length;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BuyHyphaToken', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(ACCOUNTS_URL)) {
          return jsonResponse(ACCOUNTS_ERROR, 500);
        }
        if (url.includes(PURCHASE_URL)) {
          return jsonResponse(pendingPurchase());
        }
        return jsonResponse({ error: 'not-found-sentinel' }, 404);
      }),
    );
  });

  it('keeps the transfer layout when funding accounts return 500', async () => {
    renderToken();

    expect(
      await screen.findByRole('heading', { name: 'Investor Portal' }),
    ).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(
        'Bank details are not available right now.',
      );
    });
    expect(screen.getByText('What you get')).toBeTruthy();
    expect(screen.getByText('How it works')).toBeTruthy();
    expect(
      document
        .querySelector('[aria-current="step"]')
        ?.closest('li')
        ?.textContent?.includes('Transfer'),
    ).toBe(true);
    expect(screen.getByLabelText('You invest')).toBeTruthy();
    expect(screen.getByText('You receive')).toBeTruthy();
    expect(screen.getByText('EUR · SEPA')).toBeTruthy();
    expect(screen.getByText('USD · ACH')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    ).toHaveProperty('disabled', true);

    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    expect(accountsFetchCount(fetchMock)).toBe(1);
    fireEvent.change(screen.getByLabelText('You invest'), {
      target: { value: '10000' },
    });
    expect(
      (screen.getByLabelText('You invest') as HTMLInputElement).value,
    ).toBe('10,000');

    let releaseRetry: (value: Response) => void = () => undefined;
    const retryGate = new Promise<Response>((resolve) => {
      releaseRetry = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(ACCOUNTS_URL)) {
          return retryGate;
        }
        if (url.includes(PURCHASE_URL)) {
          return jsonResponse(pendingPurchase());
        }
        return jsonResponse({ error: 'not-found-sentinel' }, 404);
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(
        'Loading bank details…',
      );
    });
    expect(screen.queryByText('Preparing your account…')).toBeNull();
    expect(
      (screen.getByLabelText('You invest') as HTMLInputElement).value,
    ).toBe('10,000');
    expect(screen.getByText('EUR', { exact: true })).toBeTruthy();
    expect(screen.getByText('You receive')).toBeTruthy();

    releaseRetry(jsonResponse(ACCOUNTS_ERROR, 500));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(
        'Bank details are not available right now.',
      );
    });
    expect(
      (screen.getByLabelText('You invest') as HTMLInputElement).value,
    ).toBe('10,000');
  });

  it('keeps the transfer layout when the purchase endpoint returns 500', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(PURCHASE_URL)) {
          return jsonResponse({ error: 'Failed to load purchase' }, 500);
        }
        if (url.includes(ACCOUNTS_URL)) {
          return jsonResponse(ACCOUNTS_ERROR, 500);
        }
        return jsonResponse({ error: 'not-found-sentinel' }, 404);
      }),
    );
    renderToken();

    expect(
      await screen.findByRole('heading', { name: 'Investor Portal' }),
    ).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByLabelText('You invest')).toBeTruthy();
    });
    expect(screen.getByText('You receive')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(
      'Bank details are not available right now.',
    );
    expect(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    ).toHaveProperty('disabled', true);
  });

  it('keeps the transfer layout while the signed-in purchase is preparing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderToken();

    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Preparing your account…',
    );
    expect(
      screen.getByRole('heading', { name: 'Investor Portal' }),
    ).toBeTruthy();
    expect(screen.getByText('What you get')).toBeTruthy();
    expect(screen.getByText('How it works')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('opens the thank-you step even when recording submitted_at never finishes', async () => {
    const submitUrl = `${PURCHASE_URL}/submit`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(submitUrl)) {
          return new Promise<Response>(() => undefined);
        }
        if (url.includes(PURCHASE_URL)) {
          return jsonResponse(pendingPurchase());
        }
        if (url.includes(ACCOUNTS_URL)) {
          return jsonResponse({
            accounts: [
              BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
              BUY_HYPHA_PREVIEW_USD_ACCOUNT,
            ],
            hasMore: false,
            nextCursor: null,
          });
        }
        if (url.includes('/api/v1/buy/eur-usd')) {
          return jsonResponse({ rate: 1.08 });
        }
        if (url.includes('/api/v1/people/me')) {
          return jsonResponse({ slug: 'ada' });
        }
        return jsonResponse({ error: 'not-found-sentinel' }, 404);
      }),
    );
    renderToken();

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: "I've sent the transfer" }),
      ).toHaveProperty('disabled', true);
    });
    fireEvent.change(screen.getByLabelText('You invest'), {
      target: { value: '10000' },
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: "I've sent the transfer" }),
      ).toHaveProperty('disabled', false);
    });
    fireEvent.click(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Thank you!' }),
    ).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
  });

  it('keeps the thank-you step after the server records submitted_at', async () => {
    const submitUrl = `${PURCHASE_URL}/submit`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(submitUrl)) {
          return jsonResponse({
            ...pendingPurchase(),
            submittedAt: '2026-12-10T11:00:00.000Z',
          });
        }
        if (url.includes(PURCHASE_URL)) {
          return jsonResponse(pendingPurchase());
        }
        if (url.includes(ACCOUNTS_URL)) {
          return jsonResponse({
            accounts: [
              BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
              BUY_HYPHA_PREVIEW_USD_ACCOUNT,
            ],
            hasMore: false,
            nextCursor: null,
          });
        }
        if (url.includes('/api/v1/buy/eur-usd')) {
          return jsonResponse({ rate: 1.08 });
        }
        if (url.includes('/api/v1/people/me')) {
          return jsonResponse({ slug: 'ada' });
        }
        return jsonResponse({ error: 'not-found-sentinel' }, 404);
      }),
    );
    renderToken();

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: "I've sent the transfer" }),
      ).toHaveProperty('disabled', true);
    });
    fireEvent.change(screen.getByLabelText('You invest'), {
      target: { value: '10000' },
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: "I've sent the transfer" }),
      ).toHaveProperty('disabled', false);
    });
    fireEvent.click(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Thank you!' }),
    ).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull();
    expect(screen.queryByLabelText('You invest')).toBeNull();
    expect(screen.queryByText('Not yet received')).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'View your wallet' })
        .getAttribute('href'),
    ).toBe('/en/my-wallet');

    fireEvent.click(screen.getByRole('button', { name: 'Invest again' }));

    expect(
      await screen.findByRole('heading', { name: 'Investor Portal' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('You invest')).toBeTruthy();
    expect(screen.getByText('HYPHA-K7M2Q9NX')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: "I've sent the transfer" }),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Thank you!' })).toBeNull();
  });
});
