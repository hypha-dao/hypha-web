import { describe, it, expect, vi } from 'vitest';
import { createAuthServerHandler } from '../handler';
import type { AuthServerConfig } from '../config';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import type { ConsentGrant } from '../channel-grants';

const writeGrant = vi.fn(async () => undefined);
/** The Space check of the consent (each channel's own source); a test may make it refuse. */
const spaceCheck = vi.fn(
  async (_pool: unknown, _channelId: string, _ids: readonly number[]) =>
    undefined as void,
);
const ALL_SCOPES = [
  'spaces:read',
  'agreements:vote',
  'signals:write',
  'quests:write',
  'offline_access',
];
const hyphaGrant: ConsentGrant = {
  channelId: HYPHA_CHANNEL_ID,
  slug: 'hypha',
  isHypha: true,
  status: 'active',
  ceiling: ALL_SCOPES,
};
/** The channel grant of the signed request (#2781 PR 3b); a test may replace it. */
let channelGrant: ConsentGrant | null = hyphaGrant;
vi.mock('../channel-grants', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  grantForRequest: async () => channelGrant,
}));
vi.mock('@better-auth/oauth-provider', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  verifyOAuthQueryParams: async () => true,
}));
vi.mock('../grants', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  assertChannelSpacesExist: (...args: unknown[]) =>
    (spaceCheck as (...a: unknown[]) => Promise<void>)(...args),
  writeGrant: (...args: unknown[]) =>
    (writeGrant as (...a: unknown[]) => Promise<void>)(...args),
}));

const config = {
  enabled: true,
  host: 'auth.localhost:3000',
  corsAllowedOrigins: [],
  dcrEnabled: false,
} as unknown as AuthServerConfig;

/** The stored client row the handler reads for the kind of client (a pre-registered one here). */
const clientRow = (registration = 'registered') => ({
  clientDiscoveryId: null,
  registration,
});

const approve = async (
  scope: string | undefined,
  grants: unknown = 'all',
  registration = 'registered',
) => {
  const server = {
    config: { secret: 'handler-test-secret-'.padEnd(48, 'x') },
    pool: {
      query: async (sql: string) => ({
        rows: sql.includes('from as_oauth_client')
          ? [clientRow(registration)]
          : [],
      }),
    },
    ensureChannelResourceSync: async () => 0,
    auth: {
      handler: async () =>
        new Response(JSON.stringify({ url: 'http://app/cb?code=c' }), {
          status: 200,
        }),
      api: { getSession: async () => ({ user: { id: 'did:privy:a' } }) },
    },
  };
  const handle = createAuthServerHandler(
    () => config,
    () => server as never,
  );
  return handle(
    new Request('http://auth.localhost:3000/api/auth/oauth2/consent', {
      method: 'POST',
      headers: {
        host: 'auth.localhost:3000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        accept: true,
        scope,
        space_grants: grants,
        oauth_query: 'client_id=app-1&sig=x',
        expected_person: 'did:privy:a',
      }),
    }),
  );
};

describe('the stored grant is only replaced by an approval of the read scope', () => {
  it('an approval without spaces:read leaves the stored grant alone', async () => {
    writeGrant.mockClear();
    const res = await approve('offline_access');
    expect(res.status).toBe(200);
    expect(writeGrant).not.toHaveBeenCalled();
  });

  it('an approval with spaces:read stores the person, the client and the choice', async () => {
    writeGrant.mockClear();
    const res = await approve('spaces:read offline_access');
    expect(res.status).toBe(200);
    expect(writeGrant).toHaveBeenCalledTimes(1);
    expect(writeGrant).toHaveBeenCalledWith(
      expect.anything(),
      'did:privy:a',
      'app-1',
      HYPHA_CHANNEL_ID,
      'all',
    );
  });

  it('selected space ids reach storage unchanged', async () => {
    writeGrant.mockClear();
    const res = await approve('spaces:read', [3, 7]);
    expect(res.status).toBe(200);
    expect(writeGrant).toHaveBeenCalledWith(
      expect.anything(),
      'did:privy:a',
      'app-1',
      HYPHA_CHANNEL_ID,
      [3, 7],
    );
  });

  it('an approval of signals:write without spaces:read is refused and nothing is stored', async () => {
    writeGrant.mockClear();
    for (const scope of ['signals:write', 'signals:write offline_access']) {
      const res = await approve(scope);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid_request');
    }
    expect(writeGrant).not.toHaveBeenCalled();
  });

  it('signals:write with spaces:read stores the choice of spaces once, as for a read approval', async () => {
    writeGrant.mockClear();
    const res = await approve('spaces:read signals:write offline_access', [4]);
    expect(res.status).toBe(200);
    expect(writeGrant).toHaveBeenCalledTimes(1);
    expect(writeGrant).toHaveBeenCalledWith(
      expect.anything(),
      'did:privy:a',
      'app-1',
      HYPHA_CHANNEL_ID,
      [4],
    );
  });

  it('an approval that names no scope is refused and nothing is stored', async () => {
    writeGrant.mockClear();
    for (const scope of [undefined, '', '   ']) {
      const res = await approve(scope);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid_request');
    }
    expect(writeGrant).not.toHaveBeenCalled();
  });

  it('a dynamically registered client is refused signals:write; its own scopes still pass', async () => {
    writeGrant.mockClear();
    const refused = await approve('spaces:read signals:write', 'all', 'dcr');
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe('invalid_scope');
    expect(writeGrant).not.toHaveBeenCalled();
    expect((await approve('spaces:read', 'all', 'dcr')).status).toBe(200);
  });

  it('an approval on a channel with no active grant for the client is refused and nothing is stored', async () => {
    writeGrant.mockClear();
    try {
      for (const grant of [null, { ...hyphaGrant, status: 'suspended' }]) {
        channelGrant = grant;
        const res = await approve('spaces:read offline_access');
        expect(res.status).toBe(403);
        expect((await res.json()).error).toBe('access_denied');
      }
      expect(writeGrant).not.toHaveBeenCalled();
    } finally {
      channelGrant = hyphaGrant;
    }
  });

  it('an approval above the channel grant ceiling is refused (a forged approval)', async () => {
    writeGrant.mockClear();
    try {
      channelGrant = {
        ...hyphaGrant,
        ceiling: ['spaces:read', 'offline_access'],
      };
      const res = await approve('spaces:read signals:write');
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid_scope');
      expect(writeGrant).not.toHaveBeenCalled();
      expect((await approve('spaces:read offline_access')).status).toBe(200);
    } finally {
      channelGrant = hyphaGrant;
    }
  });

  it('on another channel the Space ids are checked against that channel, then stored on it (PR 4)', async () => {
    writeGrant.mockClear();
    spaceCheck.mockClear();
    const other = 'c0ffee00-0000-4000-8000-000000000001';
    try {
      channelGrant = {
        ...hyphaGrant,
        channelId: other,
        slug: 'amsterdam',
        isHypha: false,
      };
      const { GrantError } = await import('../grants');
      spaceCheck.mockRejectedValueOnce(new GrantError('unknown_space'));
      const unknown = await approve('spaces:read', [9]);
      expect(unknown.status).toBe(400);
      expect((await unknown.json()).error).toBe('unknown_space');
      expect(writeGrant).not.toHaveBeenCalled();
      // The channel's data could not be read now: a 503 to try again, not a wrong choice.
      spaceCheck.mockRejectedValueOnce(
        new GrantError('space_check_unavailable'),
      );
      const unavailable = await approve('spaces:read', [9]);
      expect(unavailable.status).toBe(503);
      expect((await unavailable.json()).error).toBe('space_check_unavailable');
      expect(writeGrant).not.toHaveBeenCalled();
      const listed = await approve('spaces:read', [3]);
      expect(listed.status).toBe(200);
      expect(spaceCheck).toHaveBeenLastCalledWith(
        expect.anything(),
        other,
        [3],
        undefined,
      );
      expect(writeGrant).toHaveBeenLastCalledWith(
        expect.anything(),
        'did:privy:a',
        'app-1',
        other,
        [3],
      );
      writeGrant.mockClear();
      const all = await approve('spaces:read', 'all');
      expect(all.status).toBe(200);
      expect(writeGrant).toHaveBeenCalledWith(
        expect.anything(),
        'did:privy:a',
        'app-1',
        other,
        'all',
      );
    } finally {
      channelGrant = hyphaGrant;
    }
  });
});
