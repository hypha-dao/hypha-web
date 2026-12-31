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

describe('core-contributors:write in the scope vocabulary', () => {
  it('is issued, is a write scope, starts unticked for every client and needs spaces:read', () => {
    expect(AUTH_SERVER_SCOPES).toContain('core-contributors:write');
    expect(AUTH_SERVER_WRITE_SCOPES).toContain('core-contributors:write');
    expect(ALWAYS_UNTICKED_SCOPES).toContain('core-contributors:write');
    expect(SCOPES_REQUIRING_SPACES_READ).toContain('core-contributors:write');
  });

  it('metadata-document clients may carry it; dynamically registered clients never', () => {
    expect(CIMD_ALLOWED_SCOPES).toContain('core-contributors:write');
    expect(scopesForClientKind('cimd')).toContain('core-contributors:write');
    expect(DCR_ALLOWED_SCOPES).not.toContain('core-contributors:write');
    expect(scopesForClientKind('dcr')).not.toContain('core-contributors:write');
  });

  it('the MCP resource accepts it only while MCP writes are on; the API never', () => {
    expect(MCP_WRITE_SCOPES).toContain('core-contributors:write');
    expect(allowedScopesForResource(MCP, { mcpWritesEnabled: true })).toContain(
      'core-contributors:write',
    );
    expect(
      allowedScopesForResource(MCP, { mcpWritesEnabled: false }),
    ).not.toContain('core-contributors:write');
    for (const mcpWritesEnabled of [false, true]) {
      expect(allowedScopesForResource(API, { mcpWritesEnabled })).not.toContain(
        'core-contributors:write',
      );
    }
    expect(API_RESOURCE_SCOPES).not.toContain('core-contributors:write');
  });

  it('a first authorize request that asks for it also asks for spaces:read', () => {
    expect(withImpliedScopes(['core-contributors:write'])).toEqual([
      'core-contributors:write',
      'spaces:read',
      'offline_access',
    ]);
  });

  it('has its own consent copy with the stronger warning', () => {
    expect(describeScope('core-contributors:write')).toEqual({
      key: 'coreContributorsWrite',
      hasWarning: true,
    });
  });
});

describe('consent text of core-contributors:write', () => {
  const LOCALES = ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt'] as const;
  const read = (locale: string) => {
    const consent = JSON.parse(
      readFileSync(
        new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
        'utf8',
      ),
    ).AuthServer.consent;
    return consent.scopes.coreContributorsWrite as {
      title: string;
      covers: string;
      help: string;
      warning: string;
    };
  };

  it('English names posting activity, that it is not selected by default, and that posts stay', () => {
    const { title, covers, help, warning } = read('en');
    expect(title).toBe('Write contributor updates');
    expect(covers).toMatch(/activity updates/i);
    expect(covers).toMatch(/own core contributor page/i);
    expect(help).toMatch(/in your name/i);
    expect(help).toMatch(/cannot be edited or removed/i);
    expect(help).toMatch(/not selected unless you tick it/i);
    expect(warning).toMatch(/has not approved this app/i);
    expect(warning).toMatch(/core contributor activity updates/i);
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

  it('spaces:read names core contributors in every locale', () => {
    const coreContributors: Record<string, RegExp> = {
      en: /core contributors/i,
      de: /Kernbeitragende/,
      es: /colaboradores principales/,
      fr: /contributeurs principaux/,
      mk: /клучни соработници/,
      nl: /kernbijdragers/,
      no: /kjernebidragsytere/,
      pt: /colaboradores principais/,
    };
    for (const [locale, word] of Object.entries(coreContributors)) {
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
