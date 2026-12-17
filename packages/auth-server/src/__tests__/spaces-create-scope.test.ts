import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALWAYS_UNTICKED_SCOPES,
  API_RESOURCE_SCOPES,
  AUTH_SERVER_SCOPES,
  AUTH_SERVER_WRITE_SCOPES,
  CIMD_ALLOWED_SCOPES,
  DCR_ALLOWED_SCOPES,
  MCP_READ_SCOPES,
  MCP_WRITE_SCOPES,
  SCOPES_REQUIRING_SPACES_READ,
  allowedScopesForResource,
  scopesForClientKind,
} from '../config';
import { describeScope } from '../scope-copy';
import { grantableScopes } from '../grantable-scopes';

const MCP = 'https://app.example.com/mcp/hypha';
const API = 'https://app.example.com/api/v2';

describe('spaces:create in the scope vocabulary (#3010)', () => {
  it('is issued, is a write scope and starts unticked for every client', () => {
    expect(AUTH_SERVER_SCOPES).toContain('spaces:create');
    expect(AUTH_SERVER_WRITE_SCOPES).toContain('spaces:create');
    expect(ALWAYS_UNTICKED_SCOPES).toContain('spaces:create');
  });

  it('does not act in chosen spaces, so it does not pull in the space picker', () => {
    expect(SCOPES_REQUIRING_SPACES_READ).not.toContain('spaces:create');
  });

  it('only registered clients may carry it: never metadata-document or dynamic clients', () => {
    expect(scopesForClientKind('registered')).toContain('spaces:create');
    expect(CIMD_ALLOWED_SCOPES).not.toContain('spaces:create');
    expect(DCR_ALLOWED_SCOPES).not.toContain('spaces:create');
  });

  it('the API resource accepts it; an MCP resource never, whatever the write switch', () => {
    expect(API_RESOURCE_SCOPES).toContain('spaces:create');
    for (const mcpWritesEnabled of [false, true]) {
      expect(allowedScopesForResource(API, { mcpWritesEnabled })).toContain(
        'spaces:create',
      );
      expect(allowedScopesForResource(MCP, { mcpWritesEnabled })).not.toContain(
        'spaces:create',
      );
    }
    expect(MCP_READ_SCOPES).not.toContain('spaces:create');
    expect(MCP_WRITE_SCOPES).not.toContain('spaces:create');
  });

  it('is grantable only with the client, the resource and the ceiling all allowing it', () => {
    const base = {
      kind: 'registered' as const,
      clientScopes: ['spaces:read', 'spaces:create', 'offline_access'],
      resources: [API],
      ceiling: ['spaces:read', 'spaces:create', 'offline_access'],
      mcpWritesEnabled: false,
    };
    expect(grantableScopes(base)).toContain('spaces:create');
    expect(
      grantableScopes({ ...base, ceiling: ['spaces:read', 'offline_access'] }),
    ).not.toContain('spaces:create');
    expect(
      grantableScopes({ ...base, clientScopes: ['spaces:read'] }),
    ).not.toContain('spaces:create');
    expect(grantableScopes({ ...base, resources: [MCP] })).not.toContain(
      'spaces:create',
    );
  });

  it('has its own consent copy with the stronger warning', () => {
    expect(describeScope('spaces:create')).toEqual({
      key: 'spacesCreate',
      hasWarning: true,
    });
  });
});

describe('consent text of spaces:create', () => {
  const LOCALES = ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt'] as const;
  it.each(LOCALES)('%s has title, covers, help and warning', (locale) => {
    const consent = JSON.parse(
      readFileSync(
        new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
        'utf8',
      ),
    ).AuthServer.consent;
    const copy = consent.scopes.spacesCreate as Record<string, string>;
    for (const key of ['title', 'covers', 'help', 'warning'])
      expect(copy[key]?.trim().length).toBeGreaterThan(0);
  });
});
