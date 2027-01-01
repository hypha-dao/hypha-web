// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POLL } from '@hypha-platform/core/poll';

import {
  MockLink,
  homeWallet,
  homeWalletAsset,
  resetHomeWallet,
  translate,
} from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useLocale: () => 'en',
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock(
  '@hypha-platform/core/use-me',
  async () => (await import('./home-test-utils')).homeUseMeStubs,
);

import { HomeWalletWidget } from '../home-wallet';

function renderWallet() {
  return render(<HomeWalletWidget lang="en" slot="rail" personSlug="vlad" />);
}

const rows = () => screen.queryAllByTestId('home-wallet-row');
const row = (symbol: string) =>
  within(rows().find((item) => item.getAttribute('data-symbol') === symbol)!);
const balance = (symbol: string) =>
  row(symbol).getByTestId('home-wallet-balance').textContent;
const worth = (symbol: string) =>
  row(symbol).queryByTestId('home-wallet-worth')?.textContent ?? null;
const lastAsked = () => homeWallet.asked.at(-1);
/** Where each Open wallet link in the widget goes. */
const openWalletLinks = () =>
  screen
    .getAllByRole('link', { name: /walletOpen/ })
    .map((link) => link.getAttribute('href'));

describe('HomeWalletWidget', () => {
  beforeEach(() => resetHomeWallet());
  afterEach(cleanup);

  it('is titled My wallet, with the wallet icon and a link to the Wallet page', () => {
    renderWallet();
    const widget = screen.getByTestId('home-widget-my-wallet');
    expect(widget.getAttribute('data-home-slot')).toBe('rail');
    const heading = within(widget).getByRole('heading', { level: 2 });
    expect(heading.id).toBe('my-wallet');
    expect(heading.textContent).toContain('walletTitle');
    expect(within(heading).getByTestId('section-icon-wallet')).toBeTruthy();
    const open = within(widget).getByRole('link', { name: /walletOpen/ });
    expect(open.getAttribute('href')).toBe('/en/my-wallet');
    // In the header, next to the title, and nowhere else in the widget.
    expect(open.parentElement).toBe(heading.parentElement);
    expect(openWalletLinks()).toEqual(['/en/my-wallet']);
  });

  it('lists USDC, EURC, ETH and HYPHA, in that order, with balance and worth', () => {
    renderWallet();
    expect(rows().map((item) => item.getAttribute('data-symbol'))).toEqual([
      'USDC',
      'EURC',
      'ETH',
      'HYPHA',
    ]);
    expect(screen.getByRole('list').getAttribute('aria-label')).toBe(
      'walletList',
    );
    expect(balance('USDC')).toBe('150.50');
    expect(worth('USDC')).toBe('$150.50');
    expect(balance('EURC')).toBe('40.00');
    expect(worth('EURC')).toBe('$44.00');
    // The wallet holds ETH as WETH; the row is named ETH.
    expect(balance('ETH')).toBe('0.50');
    expect(worth('ETH')).toBe('$1500.00');
  });

  it('shows the HYPHA balance and what it is worth at the price the wallet gives', () => {
    renderWallet();
    expect(balance('HYPHA')).toBe('1,200.00');
    // 1,200 HYPHA at 0.25 USD, as the assets response priced it.
    expect(worth('HYPHA')).toBe('$300.00');
  });

  it('totals the four rows, HYPHA included', () => {
    renderWallet();
    // 150.50 + 44 + 1,500 + 300
    expect(screen.getByTestId('home-wallet-total').textContent).toBe(
      '$1994.50',
    );
    expect(screen.queryByTestId('home-wallet-unpriced')).toBeNull();
  });

  it('leaves other tokens of the wallet out of the list and the total', () => {
    resetHomeWallet({
      assets: [
        homeWalletAsset('USDC', 10, 1),
        {
          ...homeWalletAsset('HYPHA', 999, 5),
          symbol: 'HYPHA',
          address: '0x2222222222222222222222222222222222222222',
        },
      ],
    });
    renderWallet();
    // A token that only calls itself HYPHA is not HYPHA.
    expect(balance('HYPHA')).toBe('0.00');
    expect(worth('HYPHA')).toBe('$0.00');
    expect(screen.getByTestId('home-wallet-total').textContent).toBe('$10.00');
  });

  it('shows a balance without a worth, and says so by the total, when a token has no price', () => {
    resetHomeWallet({
      assets: [
        homeWalletAsset('HYPHA', 1200, 0.25),
        homeWalletAsset('USDC', 100, 1),
        homeWalletAsset('WETH', 0.5, 0),
      ],
    });
    renderWallet();
    expect(balance('ETH')).toBe('0.50');
    expect(worth('ETH')).toBeNull();
    // Not a made-up zero: the total counts only what has a price.
    expect(screen.getByTestId('home-wallet-total').textContent).toBe('$400.00');
    expect(screen.getByTestId('home-wallet-unpriced').textContent).toBe(
      'walletUnpriced:{"tokens":"ETH"}',
    );
    // A token that is not held needs no price.
    expect(worth('EURC')).toBe('$0.00');
  });

  it('still shows HYPHA when its price is missing: the balance, no worth', () => {
    resetHomeWallet({ assets: [homeWalletAsset('HYPHA', 80, 0)] });
    renderWallet();
    expect(balance('HYPHA')).toBe('80.00');
    expect(worth('HYPHA')).toBeNull();
    expect(screen.getByTestId('home-wallet-unpriced').textContent).toBe(
      'walletUnpriced:{"tokens":"HYPHA"}',
    );
  });

  it('has its one-line subtitle under the title', () => {
    renderWallet();
    const header = screen.getByRole('heading', { level: 2 }).parentElement!
      .parentElement!;
    const lines = header.querySelectorAll('p');
    expect(lines).toHaveLength(1);
    expect(lines[0]!.textContent).toBe('walletSubtitle');
  });

  it('asks for the wallet of the person it was given, on the slow tier', () => {
    renderWallet();
    expect(lastAsked()).toEqual({
      personSlug: 'vlad',
      refreshInterval: POLL.SLOW,
    });
    expect(homeWallet.asked.every((asked) => asked.personSlug === 'vlad')).toBe(
      true,
    );
  });

  it('shows a skeleton while the balances load', () => {
    resetHomeWallet({ assets: [], isLoading: true });
    renderWallet();
    const loading = screen.getByTestId('home-wallet-loading');
    expect(loading.getAttribute('aria-busy')).toBe('true');
    expect(rows()).toEqual([]);
    expect(screen.queryByTestId('home-wallet-empty')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('waits for the profile before it asks, and shows the skeleton meanwhile', () => {
    resetHomeWallet({ person: undefined, personLoading: true });
    renderWallet();
    expect(lastAsked()?.personSlug).toBeUndefined();
    expect(screen.getByTestId('home-wallet-loading')).toBeTruthy();
    expect(screen.queryByTestId('home-wallet-none')).toBeNull();
  });

  it('asks anyway when the profile could not be read', () => {
    resetHomeWallet({ person: undefined, personLoading: false });
    renderWallet();
    expect(lastAsked()?.personSlug).toBe('vlad');
    expect(rows()).toHaveLength(4);
  });

  it('says the wallet could not be loaded, with a retry, when the first load fails', () => {
    resetHomeWallet({ assets: [], error: new Error('rpc down') });
    renderWallet();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(
      'couldNotLoad:{"section":"sectionWallet"}',
    );
    expect(rows()).toEqual([]);
    fireEvent.click(within(alert).getByRole('button', { name: 'retry' }));
    expect(homeWallet.retried).toBe(1);
    // The way to the Wallet page stays.
    expect(
      screen.getByRole('link', { name: /walletOpen/ }).getAttribute('href'),
    ).toBe('/en/my-wallet');
  });

  it('keeps the balances it had when a refresh fails', () => {
    resetHomeWallet({ error: new Error('rpc down') });
    renderWallet();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(rows()).toHaveLength(4);
    expect(balance('HYPHA')).toBe('1,200.00');
  });

  it('shows the empty state when none of the four is held, with Open wallet in the header only', () => {
    resetHomeWallet({
      assets: [
        homeWalletAsset('HYPHA', 0, 0.25),
        homeWalletAsset('USDC', 0, 1),
        homeWalletAsset('EURC', 0, 1.1),
        homeWalletAsset('WETH', 0, 3000),
      ],
    });
    renderWallet();
    const empty = screen.getByTestId('home-wallet-empty');
    expect(empty.textContent).toBe('walletEmpty');
    expect(within(empty).queryByRole('link')).toBeNull();
    // The one way to the wallet is the header action.
    expect(openWalletLinks()).toEqual(['/en/my-wallet']);
    expect(rows()).toEqual([]);
    expect(screen.queryByTestId('home-wallet-total')).toBeNull();
  });

  it.each([
    ['no address', null],
    ['an empty address', ''],
    ['an address that is not a wallet', 'not-a-wallet'],
  ])(
    'says there is no wallet, and asks for no balances, for a profile with %s',
    (_case, address) => {
      resetHomeWallet({ person: { slug: 'vlad', address } });
      renderWallet();
      const none = screen.getByTestId('home-wallet-none');
      expect(none.textContent).toBe('walletNone');
      expect(within(none).queryByRole('link')).toBeNull();
      expect(openWalletLinks()).toEqual(['/en/my-wallet']);
      expect(
        homeWallet.asked.every((asked) => asked.personSlug === undefined),
      ).toBe(true);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(rows()).toEqual([]);
    },
  );

  it('lays the same rows out in the main column', () => {
    render(<HomeWalletWidget lang="en" slot="main" personSlug="vlad" />);
    expect(
      screen
        .getByTestId('home-widget-my-wallet')
        .getAttribute('data-home-slot'),
    ).toBe('main');
    expect(rows()).toHaveLength(4);
  });
});
