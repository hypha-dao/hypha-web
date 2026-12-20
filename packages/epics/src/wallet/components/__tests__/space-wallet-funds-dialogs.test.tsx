// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignerMismatchError } from '@hypha-platform/core/client';

const PROFILE = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const RECIPIENT = '0xcccccccccccccccccccccccccccccccccccccccc';
const HYPHA = '0x8b93862835C36e9689E9bb1Ab21De3982e266CD3';

const h = vi.hoisted(() => ({
  transferOptions: [] as unknown[],
  transferTokens: vi.fn(),
  transferError: null as unknown,
  stablecoins: [] as { address: string; symbol: string; value: number }[],
  isTransferring: false,
  useFundWallet: vi.fn(),
  banking: vi.fn(),
  fetched: [] as string[],
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
/** Only the locale list is read here; the package index also loads the Next middleware. */
vi.mock('@hypha-platform/i18n', () => ({
  routing: { locales: ['en', 'de', 'es', 'fr', 'pt', 'nl', 'no', 'mk'] },
}));
vi.mock('@hypha-platform/i18n/navigation', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  usePathname: () => '/en',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: vi.fn(),
  getPathname: () => '/en',
}));
vi.mock('@hypha-platform/core/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@hypha-platform/core/client')>()),
  useJwt: () => ({ jwt: 'jwt', isLoadingJwt: false }),
  useMe: () => ({
    person: { id: 1, slug: 'alice', name: 'Alice', address: PROFILE },
    isLoading: false,
  }),
  useMatrix: () => ({ client: null }),
  useMatrixUserIdsByPersonIds: () => ({ personIdToMatrixUserId: {} }),
  useTransferTokensMutation: (options: unknown) => {
    h.transferOptions.push(options);
    return {
      transferTokens: h.transferTokens,
      isTransferring: h.isTransferring,
      transferError: h.transferError,
    };
  },
}));
vi.mock('../../../treasury/hooks/use-user-assets', () => ({
  useUserAssets: () => ({
    assets: [
      {
        address: HYPHA,
        symbol: 'HYPHA',
        name: 'Hypha',
        type: 'utility',
        value: 10,
        usdEqual: 10,
      },
      ...h.stablecoins.map((coin) => ({
        ...coin,
        name: coin.symbol,
        type: 'utility',
        usdEqual: coin.value,
      })),
    ],
    isLoading: false,
    error: null,
    manualUpdate: vi.fn(async () => undefined),
  }),
}));
vi.mock('../../../treasury/hooks/use-fund-wallet', () => ({
  useFundWallet: (...args: unknown[]) => {
    h.useFundWallet(...args);
    return { fundWallet: vi.fn() };
  },
}));
vi.mock('../../../banking/hooks', () => {
  const hook = (name: string) => () => {
    h.banking(name);
    return {};
  };
  return {
    useBankCustomerStatus: hook('status'),
    useOpenBankVerification: hook('verification'),
    useProvisionVirtualAccount: hook('provision'),
    useRequestBankOnboarding: hook('onboarding'),
    useVirtualAccounts: hook('accounts'),
  };
});
vi.mock('../wallet-qr-scan-button', () => ({
  WalletQrScanButton: () => <button type="button">scan</button>,
}));

import {
  SendFundsDialog,
  WithdrawFundsDialog,
} from '../space-wallet-funds-dialogs';
import {
  ActionCapabilitiesProvider,
  type ActionCapabilitiesValue,
} from '../../../common/action-capabilities';

const HOST: ActionCapabilitiesValue = {
  unsupportedActions: 'hide',
  fullAppOrigin: 'https://app.example',
  pipelineData: true,
  voteLive: true,
  createActions: ['wallet'],
};

/** Under the capabilities a white-label host with `wallet` mounts. */
const onHost = (node: React.ReactNode) =>
  render(
    <ActionCapabilitiesProvider value={HOST}>
      {node}
    </ActionCapabilitiesProvider>,
  );

const noop = () => undefined;

beforeEach(() => {
  h.transferOptions = [];
  h.transferError = null;
  h.isTransferring = false;
  h.stablecoins = [];
  h.fetched = [];
  h.transferTokens.mockReset();
  h.transferTokens.mockResolvedValue([{ token: HYPHA, txHash: '0xhash' }]);
  h.useFundWallet.mockClear();
  h.banking.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      h.fetched.push(String(input));
      return new Response('{}', { status: 404 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SendFundsDialog by address only (host)', () => {
  it('requests no directory and no connections; no memo, no top-up', async () => {
    onHost(
      <SendFundsDialog
        open
        onOpenChange={noop}
        personSlug="alice"
        addressOnly
      />,
    );
    await act(async () => undefined);

    expect(screen.getByLabelText('baseAddress')).toBeTruthy();
    expect(screen.queryByText('sendTokensSeeMore')).toBeNull();
    expect(screen.queryByText('sendTokensMemo')).toBeNull();
    expect(h.fetched).toEqual([]);
    expect(h.useFundWallet).not.toHaveBeenCalled();
    for (const options of h.transferOptions) {
      expect(options).toEqual({
        authToken: 'jwt',
        signerGuard: { profileAddress: PROFILE },
      });
    }
  });

  it('sends to a typed address, with no memo', async () => {
    onHost(
      <SendFundsDialog
        open
        onOpenChange={noop}
        personSlug="alice"
        addressOnly
      />,
    );
    const input = screen.getByLabelText('baseAddress');

    fireEvent.change(input, { target: { value: '0x123' } });
    expect(screen.getByText('invalidAddress')).toBeTruthy();
    expect(
      (screen.getByText('sendTokensPickFirst') as HTMLButtonElement).closest(
        'button',
      )?.disabled,
    ).toBe(true);

    fireEvent.change(input, { target: { value: ` ${RECIPIENT} ` } });
    await act(async () => {
      fireEvent.click(screen.getByText('sendTokensSend'));
    });

    expect(h.transferTokens).toHaveBeenCalledWith({
      recipient: RECIPIENT,
      payouts: [{ amount: '1', token: HYPHA }],
      memo: undefined,
    });
    expect(screen.getByText('sendTokensSigned')).toBeTruthy();
  });

  it('shows the refusal when the signing wallet is not the profile wallet', async () => {
    h.transferTokens.mockRejectedValue(new SignerMismatchError('mismatch'));
    onHost(
      <SendFundsDialog
        open
        onOpenChange={noop}
        personSlug="alice"
        addressOnly
      />,
    );
    fireEvent.change(screen.getByLabelText('baseAddress'), {
      target: { value: RECIPIENT },
    });
    await act(async () => {
      fireEvent.click(screen.getByText('sendTokensSend'));
    });

    expect(screen.getByText('signerMismatch')).toBeTruthy();
    expect(screen.queryByText('sendTokensSigned')).toBeNull();
  });
});

describe('SendFundsDialog in the main app (unchanged)', () => {
  it('loads the directory and connections, offers the memo, no signer check', async () => {
    render(<SendFundsDialog open onOpenChange={noop} personSlug="alice" />);
    await act(async () => undefined);

    expect(h.fetched).toContain('/api/v1/transfer-recipients');
    // The member's connections (the path is kept out of this file: a caller
    // inventory test scans sources for it).
    expect(
      h.fetched.some((url) => url.startsWith('/api/v1/people/me/intel')),
    ).toBe(true);
    expect(screen.getByText('sendTokensSeeMore')).toBeTruthy();
    expect(screen.getByText('sendTokensMemo')).toBeTruthy();
    expect(screen.queryByLabelText('baseAddress')).toBeNull();
    for (const options of h.transferOptions) {
      expect(options).toEqual({ authToken: 'jwt', signerGuard: undefined });
    }
  });
});

describe('WithdrawFundsDialog by address only (host)', () => {
  it('opens on the address form: no bank choice, no banking hooks, signer check on', () => {
    onHost(
      <WithdrawFundsDialog
        open
        onOpenChange={noop}
        personSlug="alice"
        addressOnly
      />,
    );

    expect(screen.queryByText('withdrawBankTitle')).toBeNull();
    expect(screen.queryByText('withdrawAddressTitle')).toBeNull();
    expect(screen.queryByText('back')).toBeNull();
    expect(screen.getByLabelText('baseAddress')).toBeTruthy();
    expect(h.banking).not.toHaveBeenCalled();
    expect(h.transferOptions.length).toBeGreaterThan(0);
    for (const options of h.transferOptions) {
      expect(options).toEqual({
        authToken: 'jwt',
        signerGuard: { profileAddress: PROFILE },
      });
    }
    expect(h.fetched).toEqual([]);
  });

  it('shows the refusal of the signer check', () => {
    h.transferError = new SignerMismatchError('profile-missing');
    onHost(
      <WithdrawFundsDialog
        open
        onOpenChange={noop}
        personSlug="alice"
        addressOnly
      />,
    );
    expect(screen.getByText('signerProfileMissing')).toBeTruthy();
  });
});

describe('WithdrawFundsDialog in the main app (unchanged)', () => {
  it('starts on the choice of address or bank, no signer check', () => {
    render(<WithdrawFundsDialog open onOpenChange={noop} personSlug="alice" />);

    expect(screen.getByText('withdrawAddressTitle')).toBeTruthy();
    expect(screen.getByText('withdrawBankTitle')).toBeTruthy();
    for (const options of h.transferOptions) {
      expect(options).toEqual({ authToken: 'jwt', signerGuard: undefined });
    }
  });
});

describe('a pending transfer keeps the dialog open', () => {
  it.each([
    ['Send', SendFundsDialog],
    ['Withdraw', WithdrawFundsDialog],
  ])('%s: Escape does not close it while signing', async (_name, Dialog) => {
    h.isTransferring = true;
    const onOpenChange = vi.fn();
    onHost(
      <Dialog
        open
        onOpenChange={onOpenChange}
        personSlug="alice"
        addressOnly
      />,
    );
    await act(async () => undefined);
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('Send closes as usual when nothing is pending', async () => {
    const onOpenChange = vi.fn();
    onHost(
      <SendFundsDialog
        open
        onOpenChange={onOpenChange}
        personSlug="alice"
        addressOnly
      />,
    );
    await act(async () => undefined);
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('Withdraw: a typed amount stays with its token', () => {
  const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
  const EURC = '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42';
  const ui = () => (
    <ActionCapabilitiesProvider value={HOST}>
      <WithdrawFundsDialog
        open
        onOpenChange={noop}
        personSlug="alice"
        addressOnly
      />
    </ActionCapabilitiesProvider>
  );

  it('a refresh that puts another token first keeps the amount on the token it was typed for', () => {
    h.stablecoins = [{ address: USDC, symbol: 'USDC', value: 50 }];
    const view = render(ui());
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '7' },
    });

    h.stablecoins = [
      { address: EURC, symbol: 'EURC', value: 50 },
      { address: USDC, symbol: 'USDC', value: 50 },
    ];
    view.rerender(ui());

    expect(
      (document.getElementById('withdraw-token') as HTMLSelectElement).value,
    ).toBe(USDC);
    expect(
      (document.getElementById('withdraw-amount') as HTMLInputElement).value,
    ).toBe('7');
  });
});
