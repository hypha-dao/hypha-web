import { describe, expect, it } from 'vitest';
import {
  connectAgentAvailability,
  handleConnectAgentRequest,
  type ConnectAgentMcp,
  type VerifyToken,
} from '../availability';

// Invented ids and hosts, safe to appear in test output.
const MCP: NonNullable<ConnectAgentMcp> = {
  audience: 'https://mcp.example.test/mcp',
  issuer: 'https://auth.example.test',
  allowedPersonIds: new Set(['did:privy:listed', 'did:privy:also-listed']),
};
const UNAVAILABLE = { available: false };

const verifyAs =
  (userId: string): VerifyToken =>
  async () => ({ ok: true, userId });
const call = (
  options: { token?: string; verify?: VerifyToken; mcp?: ConnectAgentMcp } = {},
) => {
  const headers: Record<string, string> = {};
  if (options.token !== undefined) headers.Authorization = options.token;
  return handleConnectAgentRequest(
    new Request('http://localhost/api/v1/people/me/connect-agent', { headers }),
    {
      verify: options.verify ?? verifyAs('did:privy:listed'),
      mcp: () => ('mcp' in options ? options.mcp! : MCP),
    },
  );
};

describe('connectAgentAvailability', () => {
  it('is available to a listed person, with the two public addresses', () => {
    expect(connectAgentAvailability(MCP, 'did:privy:listed')).toEqual({
      available: true,
      mcpUrl: 'https://mcp.example.test/mcp',
      authUrl: 'https://auth.example.test',
    });
  });

  it('is unavailable to a person who is not listed, or to nobody', () => {
    expect(connectAgentAvailability(MCP, 'did:privy:other')).toEqual(
      UNAVAILABLE,
    );
    expect(connectAgentAvailability(MCP, null)).toEqual(UNAVAILABLE);
    expect(connectAgentAvailability(MCP, '')).toEqual(UNAVAILABLE);
  });

  it('is unavailable when the MCP server is off (switch, kill switch, auth server off)', () => {
    expect(connectAgentAvailability(null, 'did:privy:listed')).toEqual(
      UNAVAILABLE,
    );
  });

  it('allows nobody when the allowlist is empty', () => {
    expect(
      connectAgentAvailability(
        { ...MCP, allowedPersonIds: new Set() },
        'did:privy:listed',
      ),
    ).toEqual(UNAVAILABLE);
  });
});

describe('handleConnectAgentRequest', () => {
  it('answers a listed person with the addresses, never cached', async () => {
    const res = await call({ token: 'Bearer good' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      available: true,
      mcpUrl: MCP.audience,
      authUrl: MCP.issuer,
    });
  });

  it('answers the same unavailable body for every refusal', async () => {
    const refusals = [
      await call({ token: 'Bearer good', verify: verifyAs('did:privy:other') }),
      await call({ token: 'Bearer good', mcp: null }),
      await call({}),
      await call({
        token: 'Bearer bad',
        verify: async () => ({ ok: false, reason: 'x' }),
      }),
      await call({
        token: 'Bearer boom',
        verify: async () => {
          throw new Error('verifier down');
        },
      }),
    ];
    for (const res of refusals) {
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual(UNAVAILABLE);
    }
  });

  it('does not verify a token when the server is off', async () => {
    let verified = false;
    await call({
      token: 'Bearer good',
      mcp: null,
      verify: async () => {
        verified = true;
        return { ok: true, userId: 'did:privy:listed' };
      },
    });
    expect(verified).toBe(false);
  });

  it('never puts the allowlist or another person in an answer', async () => {
    const texts = await Promise.all(
      [
        await call({ token: 'Bearer good' }),
        await call({
          token: 'Bearer good',
          verify: verifyAs('did:privy:other'),
        }),
      ].map((res) => res.text()),
    );
    for (const text of texts) {
      expect(text).not.toContain('did:privy');
    }
  });
});
