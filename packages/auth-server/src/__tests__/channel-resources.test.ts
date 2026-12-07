import { describe, expect, it } from 'vitest';
import {
  MCP_CHANNEL_RESOURCE_SQL_PATTERN,
  allowedScopesForResource,
  channelResourceIdentifier,
  channelSlugOfResource,
  declaredResources,
  defaultClientResources,
  isHyphaMcpResource,
  kindOfResource,
  mcpOrigin,
} from '../config';
import { validateCeiling } from '../ops';

/** #2781 PR 3b (K147): the channel of a token is the channel its MCP resource names. */
const ORIGIN = 'https://mcp.example.com';
const LEGACY = `${ORIGIN}/mcp`;
const HYPHA = `${ORIGIN}/mcp/hypha`;
const AMS = `${ORIGIN}/mcp/amsterdam`;
const API = 'https://api.example.com/v2';

describe('channel MCP resources', () => {
  it('reads the channel slug from /mcp/<slug>; the legacy /mcp is Hypha', () => {
    expect(channelSlugOfResource(HYPHA)).toBe('hypha');
    expect(channelSlugOfResource(AMS)).toBe('amsterdam');
    expect(channelSlugOfResource(LEGACY)).toBe('hypha');
    expect(channelSlugOfResource(`${LEGACY}?tenant=x`)).toBe('hypha');
    for (const other of [
      API,
      `${ORIGIN}/mcp/`,
      `${ORIGIN}/mcp/a`,
      `${ORIGIN}/mcp/Amsterdam`,
      `${ORIGIN}/mcp/amsterdam/x`,
      `${AMS}?x=1`,
      `${AMS}#x`,
      `${ORIGIN}/mcp/-x`,
      'not a url',
    ])
      expect(channelSlugOfResource(other)).toBeNull();
  });

  it('every channel resource is of the MCP kind, with the MCP scope list', () => {
    expect(kindOfResource(HYPHA)).toBe('mcp');
    expect(kindOfResource(AMS)).toBe('mcp');
    expect(kindOfResource(LEGACY)).toBe('mcp');
    expect(kindOfResource(`${ORIGIN}/mcp/`)).toBe('api');
    expect(allowedScopesForResource(AMS, { mcpWritesEnabled: false })).toEqual(
      allowedScopesForResource(LEGACY, { mcpWritesEnabled: false }),
    );
    expect(allowedScopesForResource(AMS, { mcpWritesEnabled: true })).toEqual(
      allowedScopesForResource(LEGACY, { mcpWritesEnabled: true }),
    );
  });

  it('the SQL pattern agrees with the reader on the channel shape', () => {
    const sql = new RegExp(MCP_CHANNEL_RESOURCE_SQL_PATTERN);
    for (const id of [HYPHA, AMS, 'HTTPS://mcp.example.com/mcp/ams'])
      expect(sql.test(id)).toBe(true);
    for (const id of [LEGACY, API, `${AMS}/x`, `${AMS}?x=1`, `${ORIGIN}/mcp/a`])
      expect(sql.test(id)).toBe(false);
  });

  it('the server declares /mcp/hypha next to a configured /mcp; new clients get both during the cut-over', () => {
    expect(declaredResources([API, LEGACY])).toEqual([API, LEGACY, HYPHA]);
    expect(declaredResources([API, LEGACY, HYPHA])).toEqual([
      API,
      LEGACY,
      HYPHA,
    ]);
    expect(declaredResources([API])).toEqual([API]);
    expect(defaultClientResources([API, LEGACY])).toEqual([LEGACY, HYPHA]);
    expect(defaultClientResources([API, HYPHA])).toEqual([HYPHA]);
    expect(isHyphaMcpResource(AMS)).toBe(false);
  });

  it('names the connector URL on the MCP origin', () => {
    expect(mcpOrigin([LEGACY])).toBe(ORIGIN);
    expect(mcpOrigin([])).toBeNull();
    expect(channelResourceIdentifier(ORIGIN, 'amsterdam')).toBe(AMS);
  });
});

describe('grant ceilings', () => {
  it('always hold spaces:read, keep offline_access unless the client lacks it, in vocabulary order', () => {
    expect(validateCeiling(['signals:write'])).toEqual([
      'spaces:read',
      'signals:write',
      'offline_access',
    ]);
    expect(validateCeiling(['spaces:read'], ['spaces:read'])).toEqual([
      'spaces:read',
    ]);
  });

  it('refuses a scope outside the vocabulary', () => {
    expect(() => validateCeiling(['admin'])).toThrow();
  });
});
