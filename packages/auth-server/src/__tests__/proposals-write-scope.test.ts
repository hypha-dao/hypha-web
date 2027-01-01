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

describe('proposals:write in the scope vocabulary', () => {
  it('is issued, is a write scope, starts unticked for every client and needs spaces:read', () => {
    expect(AUTH_SERVER_SCOPES).toContain('proposals:write');
    expect(AUTH_SERVER_WRITE_SCOPES).toContain('proposals:write');
    expect(ALWAYS_UNTICKED_SCOPES).toContain('proposals:write');
    expect(SCOPES_REQUIRING_SPACES_READ).toContain('proposals:write');
  });

  it('metadata-document clients may carry it; dynamically registered clients never', () => {
    expect(CIMD_ALLOWED_SCOPES).toContain('proposals:write');
    expect(scopesForClientKind('cimd')).toContain('proposals:write');
    expect(DCR_ALLOWED_SCOPES).not.toContain('proposals:write');
    expect(scopesForClientKind('dcr')).not.toContain('proposals:write');
  });

  it('the MCP resource accepts it only while MCP writes are on; the API never', () => {
    expect(MCP_WRITE_SCOPES).toContain('proposals:write');
    expect(allowedScopesForResource(MCP, { mcpWritesEnabled: true })).toContain(
      'proposals:write',
    );
    expect(
      allowedScopesForResource(MCP, { mcpWritesEnabled: false }),
    ).not.toContain('proposals:write');
    for (const mcpWritesEnabled of [false, true]) {
      expect(allowedScopesForResource(API, { mcpWritesEnabled })).not.toContain(
        'proposals:write',
      );
    }
    expect(API_RESOURCE_SCOPES).not.toContain('proposals:write');
  });

  it('a first authorize request that asks for it also asks for spaces:read', () => {
    expect(withImpliedScopes(['proposals:write'])).toEqual([
      'proposals:write',
      'spaces:read',
      'offline_access',
    ]);
  });

  it('has its own consent copy with the stronger warning', () => {
    expect(describeScope('proposals:write')).toEqual({
      key: 'proposalsWrite',
      hasWarning: true,
    });
  });
});

describe('consent text of proposals:write', () => {
  const LOCALES = ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt'] as const;
  type Copy = { title: string; covers: string; help: string; warning: string };
  const scopes = (locale: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
        'utf8',
      ),
    ).AuthServer.consent.scopes as Record<string, Copy>;
  const read = (locale: string) => scopes(locale).proposalsWrite!;
  /** The sentences of a text: split after a full stop that ends one. */
  const sentences = (text: string) => text.split(/(?<=\.)\s+/);

  it('English names drafts, that they are private, that nothing is submitted, and that it is not selected by default', () => {
    const { title, covers, help, warning } = read('en');
    expect(title).toBe('Write proposal drafts');
    expect(covers).toMatch(/create, edit and delete/i);
    expect(covers).toMatch(/your own proposal drafts/i);
    expect(help).toMatch(/private to you/i);
    expect(help).toMatch(/nothing is submitted/i);
    expect(help).toMatch(/you review and submit each proposal on Hypha/i);
    expect(help).toMatch(/not selected unless you tick it/i);
    expect(warning).toMatch(/has not approved this app/i);
    expect(warning).toMatch(/write and delete proposal drafts/i);
    expect(warning).toMatch(/in your name in the spaces below/i);
  });

  it('every locale carries its own title, covers, help and warning', () => {
    const english = read('en');
    for (const locale of LOCALES) {
      const copy = read(locale);
      expect(Object.keys(copy), locale).toEqual([
        'title',
        'covers',
        'help',
        'warning',
      ]);
      for (const key of ['title', 'covers', 'help', 'warning'] as const) {
        expect(copy[key].length, `${locale}.${key}`).toBeGreaterThan(0);
        if (locale !== 'en')
          expect(copy[key], `${locale}.${key}`).not.toBe(english[key]);
      }
      expect(copy.covers.length).toBeGreaterThan(20);
    }
  });

  it('every locale names proposal drafts in what it covers and in what it warns of', () => {
    const drafts: Record<(typeof LOCALES)[number], RegExp> = {
      en: /proposal drafts/,
      de: /Vorschlagsentwürfe/,
      es: /borradores de propuestas/,
      fr: /brouillons de propositions/,
      mk: /нацрти на предлози/,
      nl: /conceptvoorstellen/,
      no: /forslagsutkast/,
      pt: /rascunhos de propostas/,
    };
    for (const locale of LOCALES) {
      const { covers, warning } = read(locale);
      expect(covers, `${locale}.covers`).toMatch(drafts[locale]);
      expect(warning, `${locale}.warning`).toMatch(drafts[locale]);
    }
  });

  it('every locale uses the wording of the sibling write scopes for what is not approved and not selected', () => {
    for (const locale of LOCALES) {
      const sibling = scopes(locale).coreContributorsWrite!;
      const copy = read(locale);
      // "Hypha has not approved this app." opens the warning; "Allow it only if…" closes it.
      expect(sentences(copy.warning)[0], `${locale}.warning`).toBe(
        sentences(sibling.warning)[0],
      );
      expect(sentences(copy.warning).at(-1), `${locale}.warning`).toBe(
        sentences(sibling.warning).at(-1),
      );
      // "Not selected unless you tick it." closes the help.
      expect(sentences(copy.help).at(-1), `${locale}.help`).toBe(
        sentences(sibling.help).at(-1),
      );
    }
  });
});
