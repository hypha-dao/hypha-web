// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values?.ownerLabel ? `${key}:${values.ownerLabel}` : key,
}));
vi.mock('@hypha-platform/ui', () => ({
  Container: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Button: ({
    children,
    onClick,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
  }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}));

// The component is compiled with the classic JSX runtime under vitest.
(globalThis as { React?: typeof React }).React = React;

import { VerifyBankingPage } from '../verify-banking-page';

const fetchMock = vi.fn();
const assign = vi.fn();
const replaceState = vi.fn();

function reply(body: unknown) {
  return { ok: true, json: async () => body };
}

function calls() {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    body: JSON.parse((init as { body: string }).body),
  }));
}

describe('VerifyBankingPage', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    assign.mockReset();
    replaceState.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { assign, pathname: '/en/verify/banking' },
    });
    window.history.replaceState = replaceState;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows an invalid-link error when there is no token, and calls nothing', async () => {
    render(<VerifyBankingPage token={null} signedAgreementId={null} />);
    await screen.findByText('errorInvalidTitle');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validates the token, then sends the contact to a freshly requested terms page', async () => {
    fetchMock
      .mockResolvedValueOnce(
        reply({ ok: true, state: 'needs_terms', ownerLabel: 'Acme' }),
      )
      .mockResolvedValueOnce(
        reply({ ok: true, url: 'https://bridge.example/tos?x=1' }),
      );

    render(<VerifyBankingPage token="tok" signedAgreementId={null} />);

    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://bridge.example/tos?x=1'),
    );
    const [first, second] = calls();
    expect(first).toEqual({
      url: '/api/v1/banking/token-confirmation',
      body: { token: 'tok' },
    });
    expect(second).toEqual({
      url: '/api/v1/banking/terms-link',
      body: { token: 'tok', lang: 'en' },
    });
    // Fallback button if the redirect is blocked.
    expect(screen.getByText('termsButton')).toBeTruthy();
    expect(screen.getByText('termsDescription:Acme')).toBeTruthy();
  });

  it('shows the tick on a revisit when the onboarding is already done, without a terms link', async () => {
    fetchMock.mockResolvedValueOnce(
      reply({ ok: true, state: 'already_done', ownerLabel: 'Acme' }),
    );

    render(<VerifyBankingPage token="tok" signedAgreementId={null} />);

    await screen.findByText('successTitle');
    expect(calls()).toHaveLength(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it('creates the customer on return from the terms page, then shows the tick and drops the agreement id from the address bar', async () => {
    fetchMock.mockResolvedValueOnce(reply({ ok: true, ownerLabel: 'Acme' }));

    render(<VerifyBankingPage token="tok" signedAgreementId="agr-1" />);

    await screen.findByText('successTitle');
    expect(calls()).toEqual([
      {
        url: '/api/v1/banking/token-confirmation',
        body: { action: 'complete', token: 'tok', signedAgreementId: 'agr-1' },
      },
    ]);
    expect(replaceState).toHaveBeenCalledWith(
      null,
      '',
      '/en/verify/banking?token=tok',
    );
    // Never navigates anywhere (not to the banking page).
    expect(assign).not.toHaveBeenCalled();
  });

  it('offers to accept the terms again when Bridge rejected the agreement', async () => {
    fetchMock.mockResolvedValueOnce(
      reply({ ok: false, reason: 'terms_invalid' }),
    );

    render(<VerifyBankingPage token="tok" signedAgreementId="used" />);

    await screen.findByText('errorTermsTitle');
    expect(screen.getByText('errorTermsButton')).toBeTruthy();
  });

  it.each([
    ['expired', 'errorExpiredTitle'],
    ['invalid', 'errorInvalidTitle'],
  ])('shows the %s error from validation', async (reason, title) => {
    fetchMock.mockResolvedValueOnce(reply({ ok: false, reason }));
    render(<VerifyBankingPage token="tok" signedAgreementId={null} />);
    await screen.findByText(title);
    expect(assign).not.toHaveBeenCalled();
  });

  it('shows a generic error when the request fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network'));
    render(<VerifyBankingPage token="tok" signedAgreementId={null} />);
    await screen.findByText('errorGenericTitle');
  });

  it('shows the expired message when the token expires before the terms link is issued', async () => {
    fetchMock
      .mockResolvedValueOnce(
        reply({ ok: true, state: 'needs_terms', ownerLabel: 'Acme' }),
      )
      .mockResolvedValueOnce(reply({ ok: false, reason: 'expired' }));
    render(<VerifyBankingPage token="tok" signedAgreementId={null} />);
    await screen.findByText('errorExpiredTitle');
    expect(assign).not.toHaveBeenCalled();
  });

  it('explains when Bridge has the email on an account that cannot be used here', async () => {
    fetchMock.mockResolvedValueOnce(
      reply({ ok: false, reason: 'email_in_use' }),
    );
    render(<VerifyBankingPage token="tok" signedAgreementId="agreement-1" />);
    await screen.findByText('errorEmailInUseTitle');
  });

  it('shows the tick when the onboarding was completed before the terms link was issued', async () => {
    fetchMock
      .mockResolvedValueOnce(
        reply({ ok: true, state: 'needs_terms', ownerLabel: 'Acme' }),
      )
      .mockResolvedValueOnce(reply({ ok: false, reason: 'already_done' }));
    render(<VerifyBankingPage token="tok" signedAgreementId={null} />);
    await screen.findByText('successDescription:Acme');
    expect(assign).not.toHaveBeenCalled();
  });

  it('does not redirect once the contact has left the page', async () => {
    let resolveTerms: (value: unknown) => void = () => undefined;
    fetchMock
      .mockResolvedValueOnce(
        reply({ ok: true, state: 'needs_terms', ownerLabel: 'Acme' }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveTerms = resolve;
        }),
      );
    const { unmount } = render(
      <VerifyBankingPage token="tok" signedAgreementId={null} />,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    unmount();
    resolveTerms(reply({ ok: true, url: 'https://bridge.example/tos' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(assign).not.toHaveBeenCalled();
  });
});
