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

describe('pipeline:write in the scope vocabulary', () => {
  it('is issued, is a write scope, starts unticked for every client and needs spaces:read', () => {
    expect(AUTH_SERVER_SCOPES).toContain('pipeline:write');
    expect(AUTH_SERVER_WRITE_SCOPES).toContain('pipeline:write');
    expect(ALWAYS_UNTICKED_SCOPES).toContain('pipeline:write');
    expect(SCOPES_REQUIRING_SPACES_READ).toContain('pipeline:write');
  });

  it('metadata-document clients may carry it; dynamically registered clients never', () => {
    expect(CIMD_ALLOWED_SCOPES).toContain('pipeline:write');
    expect(scopesForClientKind('cimd')).toContain('pipeline:write');
    expect(DCR_ALLOWED_SCOPES).not.toContain('pipeline:write');
    expect(scopesForClientKind('dcr')).not.toContain('pipeline:write');
  });

  it('the MCP resource accepts it only while MCP writes are on; the API never', () => {
    expect(MCP_WRITE_SCOPES).toContain('pipeline:write');
    expect(allowedScopesForResource(MCP, { mcpWritesEnabled: true })).toContain(
      'pipeline:write',
    );
    expect(
      allowedScopesForResource(MCP, { mcpWritesEnabled: false }),
    ).not.toContain('pipeline:write');
    for (const mcpWritesEnabled of [false, true]) {
      expect(allowedScopesForResource(API, { mcpWritesEnabled })).not.toContain(
        'pipeline:write',
      );
    }
    expect(API_RESOURCE_SCOPES).not.toContain('pipeline:write');
  });

  it('a first authorize request that asks for it also asks for spaces:read', () => {
    expect(withImpliedScopes(['pipeline:write'])).toEqual([
      'pipeline:write',
      'spaces:read',
      'offline_access',
    ]);
  });

  it('has its own consent copy with the stronger warning', () => {
    expect(describeScope('pipeline:write')).toEqual({
      key: 'pipelineWrite',
      hasWarning: true,
    });
  });
});

describe('consent text of pipeline:write', () => {
  const LOCALES = ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt'] as const;
  const read = (locale: string) => {
    const consent = JSON.parse(
      readFileSync(
        new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
        'utf8',
      ),
    ).AuthServer.consent;
    return consent.scopes.pipelineWrite as {
      title: string;
      covers: string;
      help: string;
      warning: string;
    };
  };

  it('English names create, edit, delete, that it is not selected by default, and that emails stay out of results', () => {
    const { title, covers, help, warning } = read('en');
    expect(title).toBe('Write Pipeline');
    expect(covers).toMatch(/Create, edit and delete Pipeline opportunities/i);
    expect(help).toMatch(/in your name/i);
    expect(help).toMatch(/not selected unless you tick it/i);
    expect(warning).toMatch(/has not approved this app/i);
    expect(warning).toMatch(/Pipeline opportunities/i);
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

  it('spaces:read names Pipeline in every locale', () => {
    const pipeline: Record<string, RegExp> = {
      en: /Pipeline/,
      de: /Pipeline/,
      es: /Pipeline/,
      fr: /Pipeline/,
      mk: /Pipeline/,
      nl: /Pipeline/,
      no: /Pipeline/,
      pt: /Pipeline/,
    };
    for (const [locale, word] of Object.entries(pipeline)) {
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
