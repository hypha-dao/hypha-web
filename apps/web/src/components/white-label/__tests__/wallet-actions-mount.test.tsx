// @vitest-environment jsdom
import * as React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';

/**
 * Wallet transfers on a host (#2904): the real Wallet page client, its real
 * Send, Withdraw and Pay dialogs and the real messages, under the
 * capabilities the white-label root layout mounts (see `app/(wl)/layout.tsx`)
 * with the partner site's `wallet` on and off. Only the edges are replaced:
 * the session, the person, the Space reads, the balances, the network and the
 * smart-wallet transfer hook (whose options are recorded). No message may be
 * missing and no request may leave the page but those the read-only wallet
 * already makes.
 */

const PROFILE = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const TREASURY = '0x1234567890abcdef1234567890abcdef12345678';
const CREDITS = '0x4444444444444444444444444444444444444444';
const HYPHA = '0x8b93862835C36e9689E9bb1Ab21De3982e266CD3';

const h = vi.hoisted(() => ({
  energy: false,
  transferOptions: [] as unknown[],
  fetched: [] as string[],
  intlErrors: [] as string[],
  useFundWallet: vi.fn(),
}));

const navigation = vi.hoisted(() => {
  const router = {
    push: () => {},
    replace: () => {},
    prefetch: () => {},
    back: () => {},
    forward: () => {},
    refresh: () => {},
  };
  return async (importOriginal: () => Promise<unknown>) => ({
    ...((await importOriginal()) as object),
    useRouter: () => router,
    usePathname: () => '/en/wallet',
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({ id: 'test-space', lang: 'en' }),
  });
});
vi.mock('next/navigation', navigation);
// `packages/epics` resolves its own install of Next (another peer set).
vi.mock(
  '../../../../../../packages/epics/node_modules/next/navigation',
  navigation,
);
// The i18n index also loads the Next middleware; only the routing is read.
vi.mock('@hypha-platform/i18n', async () => ({
  routing: (await import('../../../../../../packages/i18n/src/routing'))
    .routing,
}));
vi.mock('@hypha-platform/i18n/navigation', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  usePathname: () => '/en/wallet',
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  redirect: () => {},
  getPathname: () => '/en/wallet',
}));
vi.mock('@hypha-platform/authentication', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  useAuthentication: () => ({ isAuthenticated: true, isLoading: false }),
}));
vi.mock('@hypha-platform/core/client', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  useJwt: () => ({ jwt: 'jwt', isLoadingJwt: false }),
  useMe: () => ({
    person: { id: 1, slug: 'alice', name: 'Alice', address: PROFILE },
    isLoading: false,
    meError: null,
    revalidate: async () => undefined,
  }),
  useSpaceBySlug: () => ({
    space: { slug: 'test-space', title: 'Test Space', web3SpaceId: 7 },
    isLoading: false,
  }),
  useSpaceDetailsWeb3Rpc: () => ({
    spaceDetails: { executor: TREASURY },
    isLoading: false,
  }),
  useMatrix: () => ({ client: null }),
  useMatrixUserIdsByPersonIds: () => ({ personIdToMatrixUserId: {} }),
  useTransferTokensMutation: (options: unknown) => {
    h.transferOptions.push(options);
    return {
      transferTokens: async () => [],
      isTransferring: false,
      transferError: null,
    };
  },
}));
vi.mock(
  '../../../../../../packages/epics/src/treasury/hooks/use-user-assets',
  () => ({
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
      ],
      isLoading: false,
      error: null,
      incomplete: false,
      hasCompleteSnapshot: true,
      manualUpdate: async () => undefined,
    }),
  }),
);
vi.mock(
  '../../../../../../packages/epics/src/treasury/hooks/use-fund-wallet',
  () => ({
    useFundWallet: (...args: unknown[]) => {
      h.useFundWallet(...args);
      return { fundWallet: async () => undefined };
    },
  }),
);
vi.mock(
  '../../../../../../packages/epics/src/treasury/hooks/use-space-energy',
  () => ({
    useSpaceEnergy: () => ({
      data: h.energy
        ? { enabled: true, activation: { energyTokenAddress: CREDITS } }
        : { enabled: false },
      isLoading: false,
      refresh: async () => undefined,
    }),
  }),
);
vi.mock(
  '../../../../../../packages/epics/src/treasury/hooks/use-tokens',
  () => ({
    useTokens: () => ({
      tokens: [],
      isLoading: false,
      error: null,
      revalidateTokens: async () => undefined,
    }),
  }),
);
vi.mock(
  '../../../../../../packages/epics/src/people/components/member-home-energy-panel',
  () => ({
    useMemberEnergyCommunities: () => ({
      communities: [],
      isLoading: false,
      error: null,
      refresh: async () => undefined,
    }),
  }),
);
vi.mock(
  '../../../../../../packages/epics/src/treasury/hooks/use-display-currency',
  () => ({
    useDisplayCurrency: () => ({ formatFromUsd: (n: number) => `$${n}` }),
  }),
);
vi.mock(
  '../../../../../../packages/epics/src/wallet/components/wallet-qr-scan-button',
  () => ({ WalletQrScanButton: () => null }),
);

import { defaultMessages } from '@hypha-platform/i18n/messages';
import { ActionCapabilitiesProvider } from '@hypha-platform/epics';

import { WhiteLabelWalletSection } from '../../../app/(wl)/wl/[id]/[lang]/wallet/wallet-section-client';

const SW = (
  defaultMessages as unknown as Record<string, Record<string, string>>
).SpaceWallet!;

function HostWallet({ createActions }: { createActions: string[] }) {
  return (
    <SWRConfig
      value={{
        provider: () => new Map(),
        dedupingInterval: 0,
        shouldRetryOnError: false,
      }}
    >
      <NextIntlClientProvider
        locale="en"
        messages={defaultMessages}
        timeZone="UTC"
        onError={(error) => {
          h.intlErrors.push(String(error));
        }}
      >
        <ActionCapabilitiesProvider
          value={{
            unsupportedActions: 'hide',
            fullAppOrigin: 'https://app.example',
            pipelineData: true,
            voteLive: true,
            createActions,
            questHelper: false,
            discussion: false,
            agentReplies: false,
            calls: false,
            callRecording: false,
          }}
        >
          <WhiteLabelWalletSection lang="en" spaceSlug="test-space" />
        </ActionCapabilitiesProvider>
      </NextIntlClientProvider>
    </SWRConfig>
  );
}

beforeEach(() => {
  h.energy = false;
  h.transferOptions = [];
  h.fetched = [];
  h.intlErrors = [];
  h.useFundWallet.mockClear();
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

describe('the host Wallet without `wallet`', () => {
  it.each([false, true])('stays read-only (energy Space: %s)', (energy) => {
    h.energy = energy;
    render(<HostWallet createActions={['quest', 'compass']} />);

    for (const key of [
      'addFunds',
      'sendFunds',
      'withdrawFunds',
      'payInvoice',
    ]) {
      expect(screen.queryByText(SW[key]!), key).toBeNull();
    }
    expect(h.transferOptions).toEqual([]);
    expect(h.useFundWallet).not.toHaveBeenCalled();
    expect(h.intlErrors).toEqual([]);
  });
});

describe('the host Wallet with `wallet`', () => {
  it('Send: by address only, signer check on, no request leaves the page', async () => {
    render(<HostWallet createActions={['wallet']} />);
    expect(screen.queryByText(SW.addFunds!)).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByText(SW.sendFunds!));
    });

    expect(screen.getByLabelText(SW.baseAddress!)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(SW.baseAddress!), {
      target: { value: 'not-an-address' },
    });
    expect(screen.getByText(SW.invalidAddress!)).toBeTruthy();
    expect(h.fetched).toEqual([]);
    expect(h.useFundWallet).not.toHaveBeenCalled();
    expect(h.transferOptions.length).toBeGreaterThan(0);
    for (const options of h.transferOptions) {
      expect(options).toEqual({
        authToken: 'jwt',
        signerGuard: { profileAddress: PROFILE },
      });
    }
    expect(h.intlErrors).toEqual([]);
  });

  it('Withdraw: the address form, no bank choice', async () => {
    render(<HostWallet createActions={['wallet']} />);
    await act(async () => {
      fireEvent.click(screen.getByText(SW.withdrawFunds!));
    });

    expect(screen.queryByText(SW.withdrawBankTitle!)).toBeNull();
    expect(screen.getByLabelText(SW.baseAddress!)).toBeTruthy();
    expect(h.fetched).toEqual([]);
    expect(h.intlErrors).toEqual([]);
  });

  it('Pay invoice (energy Space): the treasury, no bank details', async () => {
    h.energy = true;
    render(<HostWallet createActions={['wallet']} />);
    await act(async () => {
      fireEvent.click(screen.getByText(SW.payInvoice!));
    });

    expect(screen.getByText(SW.payTitle!)).toBeTruthy();
    expect(screen.queryByText(SW.bankAccount!)).toBeNull();
    expect(screen.getAllByText(TREASURY).length).toBeGreaterThan(0);
    for (const options of h.transferOptions) {
      expect(options).toEqual({
        authToken: 'jwt',
        signerGuard: { profileAddress: PROFILE },
      });
    }
    expect(h.fetched).toEqual([]);
    expect(h.intlErrors).toEqual([]);
  });
});
