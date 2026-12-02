import { describe, expect, it, vi } from 'vitest';

vi.mock('@hypha-platform/core/client', () => ({ useJwt: () => ({}) }));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({}),
}));

import { parseAvailability } from '../use-connect-agent-availability';

describe('parseAvailability', () => {
  it('accepts only a full, https answer', () => {
    expect(
      parseAvailability({
        available: true,
        mcpUrl: 'https://mcp.example.test/mcp',
        authUrl: 'https://auth.example.test',
      }),
    ).toEqual({
      available: true,
      mcpUrl: 'https://mcp.example.test/mcp',
      authUrl: 'https://auth.example.test',
    });
  });

  it('accepts http only on localhost, like the server', () => {
    const ok = (mcpUrl: string, authUrl: string) =>
      parseAvailability({ available: true, mcpUrl, authUrl }).available;
    expect(ok('http://localhost:3000/mcp', 'http://localhost:3000')).toBe(true);
    expect(ok('http://a.localhost/mcp', 'http://b.localhost')).toBe(true);
    expect(ok('http://evil.test/mcp', 'http://localhost:3000')).toBe(false);
    expect(ok('http://localhost.evil.test/mcp', 'https://b.test')).toBe(false);
  });

  it('treats anything else as unavailable', () => {
    for (const body of [
      null,
      undefined,
      'yes',
      {},
      { available: false },
      {
        available: 'true',
        mcpUrl: 'https://a.test/mcp',
        authUrl: 'https://b.test',
      },
      { available: true },
      {
        available: true,
        mcpUrl: 'http://a.test/mcp',
        authUrl: 'https://b.test',
      },
      {
        available: true,
        mcpUrl: 'javascript:alert(1)',
        authUrl: 'https://b.test',
      },
      { available: true, mcpUrl: 'https://a.test/mcp', authUrl: 42 },
    ]) {
      expect(parseAvailability(body)).toEqual({ available: false });
    }
  });
});
