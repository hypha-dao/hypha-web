// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TREASURY = '0x1234567890abcdef1234567890abcdef12345678';
const OWNERSHIP = '0x2222222222222222222222222222222222222222';
const CREDITS = '0x4444444444444444444444444444444444444444';

const h = vi.hoisted(() => ({
  energyEnabled: false,
  authenticated: true,
  canLogin: true,
  fundWallet: vi.fn(),
  useFundWallet: vi.fn(),
  transfer: vi.fn(),
  dialogs: vi.fn(),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}));
vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => (
    <svg data-testid="qr" data-value={value} />
  ),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    isAuthenticated: h.authenticated,
    isLoading: false,
    login: vi.fn(),
    canLogin: h.canLogin,
  }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  bankQrPayload: () => null,
  getEnergyCommunityTokensForSpace: () => [],
  useJwt: () => ({ jwt: 'jwt' }),
  useMe: () => ({
    person: { slug: 'alice', address: '0xabc' },
    isLoading: false,
    meError: null,
    revalidate: vi.fn(),
  }),
  useSpaceBySlug: () => ({ space: { title: 'Space One', web3SpaceId: 7 } }),
  useSpaceDetailsWeb3Rpc: () => ({
    spaceDetails: { executor: TREASURY },
    isLoading: false,
  }),
  useTransferTokensMutation: (...args: unknown[]) => {
    h.transfer(...args);
    return { transferTokens: vi.fn(), isTransferring: false };
  },
}));
vi.mock('../../../people/components/member-home-energy-panel', () => ({
  useMemberEnergyCommunities: () => ({
    communities: [],
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));
vi.mock('../../../spaces/components/space-access-denied', () => ({
  SpaceAccessDenied: () => <p>denied</p>,
}));
vi.mock('../../../spaces/hooks/use-user-space-state.web3.rpc', () => ({
  UserSpaceState: { NOT_LOGGED_IN: 'NOT_LOGGED_IN' },
}));
vi.mock('../../../treasury/hooks/use-display-currency', () => ({
  useDisplayCurrency: () => ({ formatFromUsd: (n: number) => `$${n}` }),
}));
vi.mock('../../../treasury/hooks/use-fund-wallet', () => ({
  useFundWallet: (...args: unknown[]) => {
    h.useFundWallet(...args);
    return { fundWallet: h.fundWallet };
  },
}));
vi.mock('../../../treasury/hooks/use-space-energy', () => ({
  useSpaceEnergy: () => ({
    data: h.energyEnabled
      ? { enabled: true, activation: { energyTokenAddress: CREDITS } }
      : { enabled: false },
    isLoading: false,
    refresh: vi.fn(),
  }),
}));
vi.mock('../../../treasury/hooks/use-tokens', () => ({
  useTokens: () => ({
    tokens: [
      {
        address: OWNERSHIP,
        type: 'ownership',
        name: 'Shares',
        symbol: 'SHR',
        space: { slug: 'space-one' },
      },
    ],
    isLoading: false,
    error: null,
    revalidateTokens: vi.fn(),
  }),
}));
vi.mock('../../../treasury/hooks/use-user-assets', () => ({
  useUserAssets: () => ({
    assets: [
      {
        address: OWNERSHIP,
        symbol: 'SHR',
        name: 'Shares',
        type: 'ownership',
        value: 5,
        usdEqual: 5,
        space: { slug: 'space-one' },
        supply: { total: 100 },
      },
    ],
    isLoading: false,
    error: null,
    incomplete: false,
    hasCompleteSnapshot: true,
    manualUpdate: vi.fn(),
  }),
}));
vi.mock('../space-wallet-funds-dialogs', () => {
  const stub = (name: string) => () => {
    h.dialogs(name);
    return <div data-testid={`dialog-${name}`} />;
  };
  return {
    AddFundsDialog: stub('add'),
    SendFundsDialog: stub('send'),
    WithdrawFundsDialog: stub('withdraw'),
  };
});

import { SpaceMemberWallet } from '../space-member-wallet';

const ACTIONS = ['addFunds', 'sendFunds', 'withdrawFunds', 'payInvoice'];

beforeEach(() => {
  h.energyEnabled = false;
  h.authenticated = true;
  h.canLogin = true;
  vi.clearAllMocks();
});
afterEach(cleanup);

describe.each([
  ['a token Space', false],
  ['an energy Space', true],
])('SpaceMemberWallet on %s', (_name, energy) => {
  beforeEach(() => {
    h.energyEnabled = energy;
  });

  it('readOnly: the balances show, no action button, no dialog, no wallet or funding hook', () => {
    render(<SpaceMemberWallet readOnly lang="en" spaceSlug="space-one" />);

    // The figures are there: the funds card and its total.
    expect(screen.getByText('funds')).toBeTruthy();
    expect(screen.getByText('$0')).toBeTruthy();
    for (const label of ACTIONS) {
      expect(screen.queryByText(label), label).toBeNull();
    }
    // The only button left is the copy of the treasury address (energy Space).
    expect(
      screen.queryAllByRole('button').map((button) => button.textContent),
    ).toEqual(energy ? [TREASURY] : []);
    for (const dialog of ['add', 'send', 'withdraw']) {
      expect(screen.queryByTestId(`dialog-${dialog}`), dialog).toBeNull();
    }
    expect(h.dialogs).not.toHaveBeenCalled();
    expect(h.useFundWallet).not.toHaveBeenCalled();
    expect(h.transfer).not.toHaveBeenCalled();
  });

  it('default (the main app): the actions, the dialogs and the card hook are all there, as before', () => {
    render(<SpaceMemberWallet lang="en" spaceSlug="space-one" />);

    for (const label of ['addFunds', 'sendFunds', 'withdrawFunds']) {
      expect(screen.getByText(label), label).toBeTruthy();
    }
    if (energy) expect(screen.getByText('payInvoice')).toBeTruthy();
    for (const dialog of ['add', 'send', 'withdraw']) {
      expect(screen.getByTestId(`dialog-${dialog}`), dialog).toBeTruthy();
    }
    expect(h.useFundWallet).toHaveBeenCalled();
  });
});

describe('SpaceMemberWallet signed out, public activity', () => {
  it('keeps the space tokens on screen and hides personal balances and payments', () => {
    h.authenticated = false;
    h.energyEnabled = false;
    render(<SpaceMemberWallet lang="en" spaceSlug="space-one" />);

    expect(screen.queryByText('denied')).toBeNull();
    expect(screen.getByText('signInForBalances')).toBeTruthy();
    expect(screen.getByText('SHR')).toBeTruthy();
    expect(screen.queryByText('5')).toBeNull();
    expect(screen.queryByText('$5')).toBeNull();
    for (const label of ACTIONS) {
      expect(screen.queryByText(label), label).toBeNull();
    }
    expect(h.useFundWallet).not.toHaveBeenCalled();
  });

  it('an energy Space still shows the treasury, not a locked section', () => {
    h.authenticated = false;
    h.energyEnabled = true;
    render(<SpaceMemberWallet lang="en" spaceSlug="space-one" />);

    expect(screen.queryByText('denied')).toBeNull();
    expect(screen.getByText(TREASURY)).toBeTruthy();
    expect(screen.queryByText('payInvoice')).toBeNull();
  });
});

describe('SpaceMemberWallet readOnly, energy Space: the treasury', () => {
  it('shows the treasury address and its QR, to read and copy, with no pay form', () => {
    h.energyEnabled = true;
    render(<SpaceMemberWallet readOnly lang="en" spaceSlug="space-one" />);

    expect(screen.getByText(TREASURY)).toBeTruthy();
    const qr = screen.getByTestId('qr');
    expect(qr.getAttribute('data-value')).toContain(TREASURY);
    // No amount field, no token choice, no pay or bank form.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText('payWithWallet')).toBeNull();
    expect(screen.queryByText('bankAccount')).toBeNull();
  });

  it('a token Space has no treasury card (as in the main app)', () => {
    h.energyEnabled = false;
    render(<SpaceMemberWallet readOnly lang="en" spaceSlug="space-one" />);
    expect(screen.queryByText(TREASURY)).toBeNull();
    expect(screen.queryByTestId('qr')).toBeNull();
  });
});
