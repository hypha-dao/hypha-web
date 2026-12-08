import { describe, expect, it } from 'vitest';
import { allowedScopesForResource } from '@hypha-platform/auth-server/server';
import { loadMcpConfig, type AuthServerView } from '../config';

const AS = {
  enabled: true as const,
  issuer: 'https://auth.example.com',
  resources: ['https://mcp.example.com/mcp'],
  allowedPersonIds: new Set(['p1']),
  scopesForResource: (): readonly string[] => ['spaces:read', 'offline_access'],
  writesEnabled: false,
} satisfies AuthServerView;

describe('loadMcpConfig', () => {
  it('is off by default and only the exact string "true" turns it on', () => {
    for (const value of [undefined, '', '1', 'TRUE', 'yes']) {
      expect(
        loadMcpConfig({ MCP_SERVER_ENABLED: value }, AS).active,
      ).toBeNull();
    }
    expect(
      loadMcpConfig({ MCP_SERVER_ENABLED: 'true' }, AS).active,
    ).not.toBeNull();
  });

  it('the kill switch wins', () => {
    const c = loadMcpConfig(
      { MCP_SERVER_ENABLED: 'true', MCP_SERVER_KILL_SWITCH: 'true' },
      AS,
    );
    expect(c.active).toBeNull();
    expect(c.reason).toContain('kill switch');
  });

  it('is off outside production (Preview shares production data)', () => {
    for (const env of ['preview', 'development']) {
      expect(
        loadMcpConfig({ MCP_SERVER_ENABLED: 'true', VERCEL_ENV: env }, AS)
          .active,
      ).toBeNull();
    }
    expect(
      loadMcpConfig(
        { MCP_SERVER_ENABLED: 'true', VERCEL_ENV: 'production' },
        AS,
      ).active,
    ).not.toBeNull();
  });

  it('needs the authorization server and a /mcp resource', () => {
    expect(
      loadMcpConfig({ MCP_SERVER_ENABLED: 'true' }, { enabled: false }).active,
    ).toBeNull();
    expect(
      loadMcpConfig(
        { MCP_SERVER_ENABLED: 'true' },
        { ...AS, resources: ['https://x.example.com/api/v2'] },
      ).active,
    ).toBeNull();
  });

  it('takes host, audience and metadata URL from the resource string, exactly', () => {
    const c = loadMcpConfig({ MCP_SERVER_ENABLED: 'true' }, AS);
    expect(c.host).toBe('mcp.example.com');
    expect(c.active).toMatchObject({
      audience: 'https://mcp.example.com/mcp',
      issuer: 'https://auth.example.com',
      resourceMetadataUrl:
        'https://mcp.example.com/.well-known/oauth-protected-resource/mcp',
    });
  });

  it('advertises exactly the scopes the authorization server lists for the selected resource', () => {
    expect(
      loadMcpConfig({ MCP_SERVER_ENABLED: 'true' }, AS).active?.scopesSupported,
    ).toEqual(['spaces:read', 'offline_access']);
    const asked: string[] = [];
    const withWrites: AuthServerView = {
      ...AS,
      resources: ['https://api.example.com/v2', 'https://mcp.example.com/mcp'],
      scopesForResource: (resource) => {
        asked.push(resource);
        return ['spaces:read', 'offline_access', 'signals:write'];
      },
    };
    expect(
      loadMcpConfig({ MCP_SERVER_ENABLED: 'true' }, withWrites).active
        ?.scopesSupported,
    ).toEqual(['spaces:read', 'offline_access', 'signals:write']);
    expect(asked).toEqual(['https://mcp.example.com/mcp']);
  });

  it('a resource the authorization server does not treat as MCP is not served (so never advertises signals:write)', () => {
    const real: AuthServerView = {
      ...AS,
      resources: ['https://mcp.example.com/v2/mcp'],
      scopesForResource: (resource) =>
        allowedScopesForResource(resource, { mcpWritesEnabled: true }),
    };
    expect(
      loadMcpConfig({ MCP_SERVER_ENABLED: 'true' }, real).active,
    ).toBeNull();
  });

  it('carries the write switch of the authorization server, off unless it is on (#2744)', () => {
    const on = { MCP_SERVER_ENABLED: 'true' };
    expect(loadMcpConfig(on, AS).active?.writesEnabled).toBe(false);
    expect(
      loadMcpConfig(on, { ...AS, writesEnabled: true }).active?.writesEnabled,
    ).toBe(true);
  });

  it('while off with no resource configured, it still knows its own host (so the unavailable answer works)', () => {
    expect(loadMcpConfig({}, { enabled: false }).host).toBe('mcp.hypha.earth');
  });

  it('gives each channel its own URL, metadata URL and scopes', () => {
    const asked: string[] = [];
    const c = loadMcpConfig(
      { MCP_SERVER_ENABLED: 'true' },
      {
        ...AS,
        scopesForResource: (r) => {
          asked.push(r);
          return ['spaces:read'];
        },
      },
    );
    const surface = c.active!.forChannel('hypha');
    expect(surface).toEqual({
      audience: 'https://mcp.example.com/mcp/hypha',
      resourceMetadataUrl:
        'https://mcp.example.com/.well-known/oauth-protected-resource/mcp/hypha',
      scopesSupported: ['spaces:read'],
    });
    expect(asked).toContain('https://mcp.example.com/mcp/hypha');
    // The legacy surface is unchanged.
    expect(c.active!.audience).toBe('https://mcp.example.com/mcp');
    expect(c.active!.resourceMetadataUrl).toBe(
      'https://mcp.example.com/.well-known/oauth-protected-resource/mcp',
    );
  });

  it('stays on when /mcp is retired from the resources (the channel URL keeps the host)', () => {
    const c = loadMcpConfig(
      { MCP_SERVER_ENABLED: 'true' },
      { ...AS, resources: ['https://mcp.example.com/mcp/hypha'] },
    );
    expect(c.active).not.toBeNull();
    expect(c.host).toBe('mcp.example.com');
    expect(c.active!.forChannel('hypha').audience).toBe(
      'https://mcp.example.com/mcp/hypha',
    );
    // No `/mcp` configured: the legacy path is off whatever its switch says.
    expect(c.active!.legacyEnabled).toBe(false);
  });

  it('the legacy audience is the configured /mcp entry on the MCP origin, exactly', () => {
    const pick = (resources: string[]) =>
      loadMcpConfig({ MCP_SERVER_ENABLED: 'true' }, { ...AS, resources })
        .active!;
    // An API resource whose path ends in /mcp is not it.
    expect(
      pick(['https://api.example.com/v2/mcp', 'https://mcp.example.com/mcp'])
        .audience,
    ).toBe('https://mcp.example.com/mcp');
    // The configured string is kept as is (a query included).
    expect(pick(['https://mcp.example.com/mcp?v=1']).audience).toBe(
      'https://mcp.example.com/mcp?v=1',
    );
  });

  it("the host is that of Hypha's own MCP resource, whatever is listed first", () => {
    const c = loadMcpConfig(
      { MCP_SERVER_ENABLED: 'true' },
      {
        ...AS,
        resources: [
          'https://other.example.com/mcp/test',
          'https://mcp.example.com/mcp',
        ],
      },
    );
    expect(c.host).toBe('mcp.example.com');
    expect(c.active!.legacyEnabled).toBe(true);
  });

  it('the legacy path is on unless MCP_LEGACY_PATH_ENABLED is exactly "false"', () => {
    const legacy = (v?: string) =>
      loadMcpConfig(
        { MCP_SERVER_ENABLED: 'true', MCP_LEGACY_PATH_ENABLED: v },
        AS,
      ).active!.legacyEnabled;
    for (const v of [undefined, '', 'true', '0', 'FALSE'])
      expect(legacy(v)).toBe(true);
    expect(legacy('false')).toBe(false);
  });
});
