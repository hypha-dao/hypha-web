// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TREASURY = '0x1234567890abcdef1234567890abcdef12345678';
const OWNERSHIP = '0x2222222222222222222222222222222222222222';
const CREDITS = '0x4444444444444444444444444444444444444444';

const h = vi.hoisted(() => ({
  energyEnabled: false,
  fundWallet: vi.fn(),
  useFundWallet: vi.fn(),
  transfer: vi.fn(),
  isTransferring: false,
  dialogs: vi.fn(),
  personAddress: '0xabc',
  stablecoins: [] as { address: string; symbol: string; value: number }[],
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
  useAuthentication: () => ({ isAuthenticated: true, isLoading: false }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  bankQrPayload: () => null,
  getEnergyCommunityTokensForSpace: () => [],
  useJwt: () => ({ jwt: 'jwt' }),
  useMe: () => ({
    person: { slug: 'alice', address: h.personAddress },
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
    return { transferTokens: vi.fn(), isTransferring: h.isTransferring };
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
      ...h.stablecoins.map((coin) => ({
        ...coin,
        name: coin.symbol,
        type: 'utility',
        usdEqual: coin.value,
        space: null,
        supply: null,
      })),
    ],
    isLoading: false,
    error: null,
    incomplete: false,
    hasCompleteSnapshot: true,
    manualUpdate: vi.fn(),
  }),
}));
vi.mock('../space-wallet-funds-dialogs', () => {
  const stub = (name: string) => (props: { addressOnly?: boolean }) => {
    h.dialogs(name, props);
    return (
      <div
        data-testid={`dialog-${name}`}
        data-address-only={String(props.addressOnly === true)}
      />
    );
  };
  return {
    AddFundsDialog: stub('add'),
    SendFundsDialog: stub('send'),
    WithdrawFundsDialog: stub('withdraw'),
  };
});

import { SpaceMemberWallet } from '../space-member-wallet';
import {
  ActionCapabilitiesProvider,
  type ActionCapabilitiesValue,
} from '../../../common/action-capabilities';

const hostCapabilities = (
  createActions: string[] | undefined,
): ActionCapabilitiesValue => ({
  unsupportedActions: 'hide',
  fullAppOrigin: 'https://app.example',
  pipelineData: true,
  voteLive: true,
  createActions,
});

/** The wallet as a white-label host page renders it (`readOnly`). */
const hostUi = (createActions: string[] | undefined) => (
  <ActionCapabilitiesProvider value={hostCapabilities(createActions)}>
    <SpaceMemberWallet readOnly lang="en" spaceSlug="space-one" />
  </ActionCapabilitiesProvider>
);
const renderOnHost = (createActions: string[] | undefined) =>
  render(hostUi(createActions));

const ACTIONS = ['addFunds', 'sendFunds', 'withdrawFunds', 'payInvoice'];

beforeEach(() => {
  h.energyEnabled = false;
  h.isTransferring = false;
  h.stablecoins = [];
  h.personAddress = '0xabc';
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

describe.each([
  ['a token Space', false],
  ['an energy Space', true],
])('SpaceMemberWallet on a host, %s', (_name, energy) => {
  beforeEach(() => {
    h.energyEnabled = energy;
  });

  it('without `wallet` the host wallet stays read-only, as before', () => {
    for (const createActions of [
      undefined,
      [],
      ['signal', 'agreement', 'contribution', 'quest', 'compass'],
    ]) {
      cleanup();
      vi.clearAllMocks();
      renderOnHost(createActions);
      for (const label of ACTIONS) {
        expect(screen.queryByText(label), label).toBeNull();
      }
      expect(h.dialogs).not.toHaveBeenCalled();
      expect(h.useFundWallet).not.toHaveBeenCalled();
      expect(h.transfer).not.toHaveBeenCalled();
      if (energy) expect(screen.getByText(TREASURY)).toBeTruthy();
    }
  });

  it('with `wallet`: Send and Withdraw by address only; no Add funds, no card hook', () => {
    renderOnHost(['wallet']);

    expect(screen.getByText('sendFunds')).toBeTruthy();
    expect(screen.getByText('withdrawFunds')).toBeTruthy();
    expect(screen.queryByText('addFunds')).toBeNull();
    expect(screen.queryByTestId('dialog-add')).toBeNull();
    for (const dialog of ['send', 'withdraw']) {
      expect(
        screen
          .getByTestId(`dialog-${dialog}`)
          .getAttribute('data-address-only'),
        dialog,
      ).toBe('true');
    }
    expect(h.useFundWallet).not.toHaveBeenCalled();
    if (energy) {
      // Pay invoice replaces the read-only treasury card.
      expect(screen.getByText('payInvoice')).toBeTruthy();
      expect(screen.queryByText(TREASURY)).toBeNull();
    } else {
      expect(screen.queryByText('payInvoice')).toBeNull();
    }
  });
});

describe('SpaceMemberWallet Pay invoice', () => {
  beforeEach(() => {
    h.energyEnabled = true;
  });

  it('on a host with `wallet`: the treasury transfer with the signer check, no bank details', () => {
    renderOnHost(['wallet']);
    fireEvent.click(screen.getByText('payInvoice'));

    expect(screen.getByText('payTitle')).toBeTruthy();
    expect(screen.queryByText('bankAccount')).toBeNull();
    expect(screen.queryByText('bankMissing')).toBeNull();
    expect(screen.getAllByText(TREASURY).length).toBeGreaterThan(0);
    expect(h.transfer).toHaveBeenCalled();
    for (const [options] of h.transfer.mock.calls) {
      expect(options).toEqual({
        authToken: 'jwt',
        signerGuard: { profileAddress: '0xabc' },
      });
    }
  });

  it('in the main app: bank details shown, no signer check (unchanged)', () => {
    render(<SpaceMemberWallet lang="en" spaceSlug="space-one" />);
    fireEvent.click(screen.getByText('payInvoice'));

    expect(screen.getByText('bankAccount')).toBeTruthy();
    expect(h.transfer).toHaveBeenCalled();
    for (const [options] of h.transfer.mock.calls) {
      expect(options).toEqual({ authToken: 'jwt', signerGuard: undefined });
    }
    for (const dialog of ['send', 'withdraw']) {
      expect(
        screen
          .getByTestId(`dialog-${dialog}`)
          .getAttribute('data-address-only'),
        dialog,
      ).toBe('false');
    }
  });
});

describe('Pay invoice while a transfer is pending', () => {
  it('stays open on Escape and Cancel until the transfer settles', async () => {
    h.energyEnabled = true;
    h.isTransferring = true;
    renderOnHost(['wallet']);
    fireEvent.click(screen.getByText('payInvoice'));
    expect(screen.getByText('payTitle')).toBeTruthy();

    fireEvent.click(screen.getByText('cancel'));
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });
    expect(screen.getByText('payTitle')).toBeTruthy();
  });
});

describe('Pay invoice: an edited amount stays with its coin', () => {
  const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
  const EURC = '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42';
  const usdc = { address: USDC, symbol: 'USDC', value: 50 };
  const eurc = { address: EURC, symbol: 'EURC', value: 50 };
  const amountInput = () =>
    document.getElementById('pay-amount') as HTMLInputElement;

  it('a refresh that adds EURC keeps the amount typed for USDC, in USDC', () => {
    h.energyEnabled = true;
    h.personAddress = OWNERSHIP;
    h.stablecoins = [usdc];
    const view = renderOnHost(['wallet']);
    fireEvent.click(screen.getByText('payInvoice'));
    fireEvent.change(amountInput(), { target: { value: '7' } });

    h.stablecoins = [eurc, usdc];
    view.rerender(hostUi(['wallet']));

    expect(amountInput().value).toBe('7');
    expect(
      (document.getElementById('pay-token') as HTMLSelectElement).value,
    ).toBe(USDC);
  });

  it('when the chosen coin drops out, the fallback coin does not inherit its amount, and its own edits stick', () => {
    h.energyEnabled = true;
    h.personAddress = OWNERSHIP;
    h.stablecoins = [eurc, usdc];
    const view = renderOnHost(['wallet']);
    fireEvent.click(screen.getByText('payInvoice'));
    fireEvent.change(amountInput(), { target: { value: '9' } });

    h.stablecoins = [usdc];
    view.rerender(hostUi(['wallet']));
    expect(amountInput().value).toBe('');

    fireEvent.change(amountInput(), { target: { value: '25' } });
    view.rerender(hostUi(['wallet']));
    expect(amountInput().value).toBe('25');
  });
});
