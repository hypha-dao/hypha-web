import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// next-intl cannot load under vitest; the white-label paths never call it.
vi.mock('@hypha-platform/i18n', () => ({
  middleware: () => new Response(null),
  routing: { locales: ['en', 'pt'], defaultLocale: 'en' },
}));

import {
  CREATE_ACTIONS,
  WHITE_LABEL_HOST_CONFIG_ENV,
  WL_CREATE_ACTIONS_HEADER,
  parseWhiteLabelHostConfig,
  readCreateActionsHeader,
  resolve,
  type ResolveOptions,
  type WhiteLabelConfig,
  type WhiteLabelHostClientRecord,
} from '..';
import {
  WALLET_ACTIONS_KILL_ENV,
  isWalletActionsKilled,
  withWalletKillSwitch,
} from '../wallet';
import { middleware } from '../../../middleware';

const AUTH = { privyClientId: 'client-abc123', cookieDomain: 'a.example.test' };
const REFUSED = { kind: 'not-found', reason: 'api-not-allowed' };

const OPTIONS: ResolveOptions = {
  locales: ['en', 'pt'],
  defaultLocale: 'en',
};

function configWith(
  client: Partial<WhiteLabelHostClientRecord>,
  login = true,
): WhiteLabelConfig {
  return {
    clients: [],
    hostClients: [
      {
        id: 'client-a',
        ...client,
        hosts: [
          {
            host: 'a.example.test',
            spaceSlug: 'space-a',
            ...(login ? { authConfig: AUTH } : {}),
          },
        ],
      },
    ],
    mainHosts: ['app.example.test'],
  };
}

/** The create actions a page of the host carries (`undefined`: no rewrite). */
function pageCreateActions(config: WhiteLabelConfig, path = '/wallet') {
  const decision = resolve('a.example.test', path, config, {
    ...OPTIONS,
    method: 'GET',
  });
  return decision.kind === 'rewrite' ? decision.createActions : undefined;
}

describe('`wallet` in a client record', () => {
  it('is a known create action, read from the host configuration', () => {
    expect(CREATE_ACTIONS).toContain('wallet');
    const [client] = parseWhiteLabelHostConfig(
      JSON.stringify([
        {
          id: 'c1',
          createActions: ['wallet', 'Wallet', 'wallets', 'quest'],
          hosts: [{ host: 'a.example.test', space: 's1' }],
        },
      ]),
    );
    expect(client?.createActions).toEqual(['wallet', 'quest']);
  });

  it('pages of a host with login carry it only when the client lists it', () => {
    expect(
      pageCreateActions(configWith({ createActions: ['wallet'] })),
    ).toEqual(['wallet']);
    expect(pageCreateActions(configWith({ createActions: ['quest'] }))).toEqual(
      ['quest'],
    );
    expect(pageCreateActions(configWith({}))).toEqual([]);
  });

  it('a host without login never carries it', () => {
    expect(
      pageCreateActions(configWith({ createActions: ['wallet'] }, false)),
    ).toEqual([]);
  });
});

describe('`wallet` opens no `/api` route', () => {
  const api = (path: string, method = 'GET') =>
    resolve('a.example.test', path, configWith({ createActions: ['wallet'] }), {
      ...OPTIONS,
      method,
    });

  it('the directory, banking, funding and transaction routes stay refused', () => {
    for (const path of [
      '/api/v1/transfer-recipients',
      '/api/v1/people/alice/banking/accounts',
      '/api/v1/people/alice/banking/bank-customers',
      '/api/v1/people/alice/transactions',
      '/api/v1/spaces/space-a/funding/accounts',
      '/api/v1/spaces/space-a/wallet-transferable-tokens',
    ]) {
      expect(api(path), path).toEqual(REFUSED);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(api('/api/v1/people/alice/assets', method), method).toEqual(
        REFUSED,
      );
      expect(api('/api/v1/people/alice/banking/accounts', method)).toEqual(
        REFUSED,
      );
    }
  });

  it('the reads the transfers use are the ones the read-only wallet already has', () => {
    for (const path of [
      '/api/v1/people/me',
      '/api/v1/people/alice/assets',
      '/api/v1/people/alice/energy/home',
    ]) {
      expect(api(path).kind, path).toBe('api-allow');
    }
  });
});

describe('the wallet kill switch', () => {
  it('`off` (any case, trimmed) turns `wallet` off and leaves the rest', () => {
    for (const value of ['off', 'OFF', ' Off ']) {
      const env = { [WALLET_ACTIONS_KILL_ENV]: value };
      expect(isWalletActionsKilled(env), value).toBe(true);
      expect(withWalletKillSwitch(['quest', 'wallet', 'compass'], env)).toEqual(
        ['quest', 'compass'],
      );
    }
  });

  it('unset or any other value leaves the client in charge', () => {
    for (const env of [
      {},
      { [WALLET_ACTIONS_KILL_ENV]: '' },
      { [WALLET_ACTIONS_KILL_ENV]: 'on' },
      { [WALLET_ACTIONS_KILL_ENV]: 'false' },
      { [WALLET_ACTIONS_KILL_ENV]: '0' },
    ]) {
      expect(isWalletActionsKilled(env), JSON.stringify(env)).toBe(false);
      expect(withWalletKillSwitch(['wallet', 'quest'], env)).toEqual([
        'wallet',
        'quest',
      ]);
    }
  });

  it('is what the layout applies to the header it reads', () => {
    const header = 'signal,wallet';
    expect(
      withWalletKillSwitch(readCreateActionsHeader(header), {
        [WALLET_ACTIONS_KILL_ENV]: 'off',
      }),
    ).toEqual(['signal']);
    expect(withWalletKillSwitch(readCreateActionsHeader(header), {})).toEqual([
      'signal',
      'wallet',
    ]);
  });
});

describe('middleware: the opt-in reaches pages from the configuration only', () => {
  const forwarded = (response: Response, name: string): string | null =>
    response.headers.get(`x-middleware-request-${name}`);
  const stubHost = (client: Record<string, unknown>, login = true) =>
    vi.stubEnv(
      WHITE_LABEL_HOST_CONFIG_ENV,
      JSON.stringify([
        {
          id: 'client-a',
          ...client,
          hosts: [
            {
              host: 'a.example.test',
              space: 'space-a',
              ...(login ? { authConfig: AUTH } : {}),
            },
          ],
        },
      ]),
    );
  const page = (headers?: Record<string, string>) =>
    middleware(
      new NextRequest(new URL('/wallet', 'https://a.example.test'), {
        method: 'GET',
        headers: { host: 'a.example.test', ...headers },
      }),
    );
  const forged = { [WL_CREATE_ACTIONS_HEADER]: 'wallet' };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('opted in: the page carries `wallet`', () => {
    stubHost({ createActions: ['wallet'] });
    expect(
      readCreateActionsHeader(forwarded(page(), WL_CREATE_ACTIONS_HEADER)),
    ).toEqual(['wallet']);
  });

  it('not opted in: a forged header is dropped, the page has no `wallet`', () => {
    stubHost({ createActions: ['quest'] });
    expect(
      readCreateActionsHeader(
        forwarded(page(forged), WL_CREATE_ACTIONS_HEADER),
      ),
    ).toEqual(['quest']);
    stubHost({});
    expect(
      readCreateActionsHeader(
        forwarded(page(forged), WL_CREATE_ACTIONS_HEADER),
      ),
    ).toEqual([]);
  });

  it('a host without login: none, even opted in and with a forged header', () => {
    stubHost({ createActions: ['wallet'] }, false);
    expect(
      readCreateActionsHeader(
        forwarded(page(forged), WL_CREATE_ACTIONS_HEADER),
      ),
    ).toEqual([]);
  });
});
