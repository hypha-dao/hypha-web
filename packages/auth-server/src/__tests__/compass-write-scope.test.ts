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

describe('compass:write in the scope vocabulary', () => {
  it('is issued, is a write scope, starts unticked for every client and needs spaces:read', () => {
    expect(AUTH_SERVER_SCOPES).toContain('compass:write');
    expect(AUTH_SERVER_WRITE_SCOPES).toContain('compass:write');
    expect(ALWAYS_UNTICKED_SCOPES).toContain('compass:write');
    expect(SCOPES_REQUIRING_SPACES_READ).toContain('compass:write');
  });

  it('metadata-document clients may carry it; dynamically registered clients never', () => {
    expect(CIMD_ALLOWED_SCOPES).toContain('compass:write');
    expect(scopesForClientKind('cimd')).toContain('compass:write');
    expect(DCR_ALLOWED_SCOPES).not.toContain('compass:write');
    expect(scopesForClientKind('dcr')).not.toContain('compass:write');
  });

  it('the MCP resource accepts it only while MCP writes are on; the API never', () => {
    expect(MCP_WRITE_SCOPES).toContain('compass:write');
    expect(allowedScopesForResource(MCP, { mcpWritesEnabled: true })).toContain(
      'compass:write',
    );
    expect(
      allowedScopesForResource(MCP, { mcpWritesEnabled: false }),
    ).not.toContain('compass:write');
    for (const mcpWritesEnabled of [false, true]) {
      expect(allowedScopesForResource(API, { mcpWritesEnabled })).not.toContain(
        'compass:write',
      );
    }
    expect(API_RESOURCE_SCOPES).not.toContain('compass:write');
  });

  it('a first authorize request that asks for it also asks for spaces:read', () => {
    expect(withImpliedScopes(['compass:write'])).toEqual([
      'compass:write',
      'spaces:read',
      'offline_access',
    ]);
  });

  it('has its own consent copy with the stronger warning', () => {
    expect(describeScope('compass:write')).toEqual({
      key: 'compassWrite',
      hasWarning: true,
    });
  });
});

describe('consent text of compass:write', () => {
  const LOCALES = ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt'] as const;
  const read = (locale: string) => {
    const consent = JSON.parse(
      readFileSync(
        new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
        'utf8',
      ),
    ).AuthServer.consent;
    return consent.scopes.compassWrite as {
      title: string;
      covers: string;
      help: string;
      warning: string;
    };
  };

  it('English names sections, drafts, comments, that voting stays in Hypha, and that it is not selected by default', () => {
    const { title, covers, help, warning } = read('en');
    expect(title).toBe('Write Compass');
    expect(covers).toMatch(/Add Compass sections/i);
    expect(covers).toMatch(/withdraw/i);
    expect(covers).toMatch(/permanently deletes/i);
    expect(covers).toMatch(/comment/i);
    expect(warning).toMatch(/withdraw/i);
    expect(help).toMatch(/in your name/i);
    expect(help).toMatch(/cannot submit a section for voting/i);
    expect(help).toMatch(/wallet/i);
    expect(help).toMatch(/cannot be edited or removed/i);
    expect(help).toMatch(/not selected unless you tick it/i);
    expect(warning).toMatch(/has not approved this app/i);
    expect(warning).toMatch(/add Compass sections/i);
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

  it('spaces:read names Compass in every locale', () => {
    const compass: Record<string, RegExp> = {
      en: /Compass/,
      de: /Compass/,
      es: /Compass/,
      fr: /Compass/,
      mk: /Compass/,
      nl: /Compass/,
      no: /Compass/,
      pt: /Compass/,
    };
    for (const [locale, word] of Object.entries(compass)) {
      const covers = JSON.parse(
        readFileSync(
          new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
          'utf8',
        ),
      ).AuthServer.consent.scopes.spacesRead.covers as string;
      expect(covers, locale).toMatch(word);
    }
  });
});
