import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALWAYS_UNTICKED_SCOPES,
  API_RESOURCE_SCOPES,
  AUTH_SERVER_SCOPES,
  AUTH_SERVER_WRITE_SCOPES,
  CIMD_ALLOWED_SCOPES,
  DCR_ALLOWED_SCOPES,
  MCP_WRITE_SCOPES,
  SCOPES_REQUIRING_SPACES_READ,
  allowedScopesForResource,
  scopesForClientKind,
} from '../config';
import { describeScope } from '../scope-copy';
import { withImpliedScopes } from '../auth';

const MCP = 'https://mcp.example.com/mcp';
const API = 'https://api.example.com/v2';

describe('quests:write in the scope vocabulary (#2610 batch 4b)', () => {
  it('is issued, is a write scope, starts unticked for every client and needs spaces:read', () => {
    expect(AUTH_SERVER_SCOPES).toContain('quests:write');
    expect(AUTH_SERVER_WRITE_SCOPES).toContain('quests:write');
    expect(ALWAYS_UNTICKED_SCOPES).toContain('quests:write');
    expect(SCOPES_REQUIRING_SPACES_READ).toContain('quests:write');
  });

  it('metadata-document clients may carry it; dynamically registered clients never', () => {
    expect(CIMD_ALLOWED_SCOPES).toContain('quests:write');
    expect(scopesForClientKind('cimd')).toContain('quests:write');
    expect(DCR_ALLOWED_SCOPES).not.toContain('quests:write');
    expect(scopesForClientKind('dcr')).not.toContain('quests:write');
  });

  it('the MCP resource accepts it only while MCP writes are on; the API never', () => {
    expect(MCP_WRITE_SCOPES).toEqual([
      'signals:write',
      'quests:write',
      'compass:write',
      'pipeline:write',
      'core-contributors:write',
      'proposals:write',
    ]);
    expect(allowedScopesForResource(MCP, { mcpWritesEnabled: true })).toContain(
      'quests:write',
    );
    expect(
      allowedScopesForResource(MCP, { mcpWritesEnabled: false }),
    ).not.toContain('quests:write');
    for (const mcpWritesEnabled of [false, true]) {
      expect(allowedScopesForResource(API, { mcpWritesEnabled })).not.toContain(
        'quests:write',
      );
    }
    expect(API_RESOURCE_SCOPES).not.toContain('quests:write');
  });

  it('a first authorize request that asks for it also asks for spaces:read', () => {
    expect(withImpliedScopes(['quests:write'])).toEqual([
      'quests:write',
      'spaces:read',
      'offline_access',
    ]);
  });

  it('has its own consent copy with the stronger warning', () => {
    expect(describeScope('quests:write')).toEqual({
      key: 'questsWrite',
      hasWarning: true,
    });
  });
});

describe('consent text of quests:write', () => {
  const LOCALES = ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt'] as const;
  const read = (locale: string) => {
    const consent = JSON.parse(
      readFileSync(
        new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
        'utf8',
      ),
    ).AuthServer.consent;
    return consent.scopes.questsWrite as {
      title: string;
      covers: string;
      help: string;
      warning: string;
    };
  };

  it('English says drafts and updates, that updates are permanent, and that it is not selected by default', () => {
    const { title, covers, help, warning } = read('en');
    expect(title).toBe('Write quests');
    expect(covers).toBe('Create quest drafts, post quest updates.');
    expect(help).toMatch(/review and submit/i);
    expect(help).toMatch(/quests you lead or belong to/i);
    expect(help).toMatch(/in your name/i);
    expect(help).toMatch(/cannot be edited or removed/i);
    expect(help).toMatch(/not selected unless you tick it/i);
    expect(warning).toMatch(/has not approved this app/i);
    expect(warning).toMatch(/quest drafts and post quest updates/i);
  });

  it('every locale carries its own title, covers, help and warning', () => {
    const english = read('en');
    for (const locale of LOCALES) {
      const copy = read(locale);
      for (const key of ['title', 'covers', 'help', 'warning'] as const) {
        expect(copy[key].length, `${locale}.${key}`).toBeGreaterThan(0);
        if (locale !== 'en')
          expect(copy[key], `${locale}.${key}`).not.toBe(english[key]);
      }
      expect(copy.covers.length).toBeGreaterThan(20);
    }
  });
});
