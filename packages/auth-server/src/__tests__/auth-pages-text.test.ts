import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LOCALES = ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt'] as const;

type Tree = Record<string, unknown>;

const authServer = (locale: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
      'utf8',
    ),
  ).AuthServer as Tree;

/** Every key path of a nested message object, with its placeholders and rich-text tags. */
const shape = (obj: Tree, prefix = ''): string[] =>
  Object.entries(obj).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [
          `${prefix}${key}:${[
            ...[...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
            ...[...value.matchAll(/<(\w+)>/g)].map((m) => `<${m[1]}>`),
          ]
            .sort()
            .join(',')}`,
        ]
      : shape(value as Tree, `${prefix}${key}.`),
  );

const at = (tree: Tree, path: string) =>
  path.split('.').reduce<unknown>((node, key) => (node as Tree)[key], tree) as
    | string
    | undefined;

/** Strings added or reworded for the page redesign (#2610): each locale has its own words. */
const NEW_TEXTS = [
  'moreInfo',
  'signedInAs',
  'identity.registered',
  'identity.unverified',
  'identity.info.cimd',
  'identity.info.registered',
  'identity.info.registeredWithHost',
  'identity.info.dcr',
  'login.title',
  'login.intro',
  'consent.wantsAccess',
  'consent.readOnly',
  'consent.writeAccess',
  'consent.sharedWithProvider',
  'consent.backTo',
  'consent.onlyYours',
  'consent.spaces.title',
  'consent.spaces.explicit.meaning',
  'consent.spaces.explicit.publicToo',
  'consent.spaces.explicit.publicDetails',
  'apps.intro',
  'apps.signInIntro',
  // What became of an app's operation (#3010).
  'operation.state.notChecked',
  'operation.state.expired',
  'operation.failure.notReported',
  'operation.failure.timedOut',
  'operation.failure.writeFailed',
  'operation.failure.chainFailed',
  'operation.failure.verificationFailed',
  'operation.failure.slugTaken',
  'operation.failure.spaceExists',
];

describe('authorization server page texts', () => {
  it('every locale has the same keys, placeholders and tags as English', () => {
    const expected = shape(authServer('en')).sort();
    for (const locale of LOCALES)
      expect(shape(authServer(locale)).sort(), locale).toEqual(expected);
  });

  it('every new text is written in each locale, not left in English', () => {
    const english = authServer('en');
    for (const locale of LOCALES) {
      if (locale === 'en') continue;
      const texts = authServer(locale);
      for (const path of NEW_TEXTS) {
        const text = at(texts, path);
        expect(text, `${locale} ${path}`).toBeTruthy();
        // "Optional" is the same word in some languages; everything here is longer.
        expect(text, `${locale} ${path}`).not.toBe(at(english, path));
      }
    }
  });

  it('English keeps the security facts on the page, short', () => {
    const en = authServer('en');
    expect(at(en, 'consent.readOnly')).toMatch(/read-only/i);
    expect(at(en, 'consent.writeAccess')).toMatch(/write/i);
    expect(at(en, 'consent.sharedWithProvider')).toMatch(/AI provider/);
    expect(at(en, 'consent.backTo')).toContain('{place}');
    expect(at(en, 'consent.onlyYours')).toMatch(/started yourself/);
    // The CIMD explanation names the address, says only that its details are published there
    // (not where the app runs), and that nothing else was checked.
    expect(at(en, 'identity.info.cimd')).toContain('{host}');
    expect(at(en, 'identity.info.cimd')).toMatch(/publishes/);
    expect(at(en, 'identity.info.cimd')).not.toMatch(/runs/);
    expect(at(en, 'identity.info.cimd')).toMatch(/Nothing else/);
    // A self-registered app's words never carry a host.
    expect(at(en, 'identity.info.dcr')).not.toContain('{host}');
  });

  it('the long consent paragraphs are gone from the page texts', () => {
    const consent = authServer('en').consent as Tree;
    expect(Object.keys(consent.client as Tree)).toEqual(['localRedirect']);
    expect(consent).not.toHaveProperty('title');
    expect(consent).not.toHaveProperty('signedInAs');
    expect(authServer('en').apps).not.toHaveProperty('kind');
  });
});
