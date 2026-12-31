import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LOCALES = ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt'] as const;

const read = (locale: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
      'utf8',
    ),
  ).AuthServer.consent.scopes.spacesRead as {
    title: string;
    covers: string;
    help: string;
  };

describe('consent text of spaces:read', () => {
  it('English names what release 1 gives and says it is shared with the AI provider', () => {
    const { title, covers, help } = read('en');
    expect(title).toBe('Read spaces');
    for (const word of ['members', 'proposals', 'votes', 'quests'])
      expect(covers).toContain(word);
    expect(covers).toMatch(/signals and discussions/i);
    expect(covers).toMatch(/Messages \(direct, spaces, ecosystems, network\)/);
    expect(help).toMatch(/provider of the AI app/i);
    // The row already carries the read-only tag, so the small text does not repeat it.
    expect(covers).not.toMatch(/read-only/i);
    // The old, understated wording is gone.
    expect(covers + help).not.toMatch(/public activity/i);
  });

  it('keeps the signal and quest distinction out of the consent text', () => {
    const { covers } = read('en');
    expect(covers).not.toMatch(/commit/i);
  });

  it('every locale carries a full text of its own (no empty value, no leftover English, no old text)', () => {
    const english = read('en');
    for (const locale of LOCALES) {
      const copy = read(locale);
      for (const key of ['title', 'covers', 'help'] as const) {
        expect(copy[key].length, `${locale}.${key}`).toBeGreaterThan(0);
        if (locale !== 'en')
          expect(copy[key], `${locale}.${key}`).not.toBe(english[key]);
      }
      expect(copy.covers).not.toMatch(/public activity|öffentliche Aktivität/i);
    }
  });

  it('every locale names Messages among what spaces:read covers', () => {
    const messages: Record<(typeof LOCALES)[number], RegExp> = {
      en: /Messages/,
      de: /Nachrichten/,
      es: /Mensajes/,
      fr: /Messages/,
      mk: /Пораки/,
      nl: /Berichten/,
      no: /meldingene/,
      pt: /Mensagens/,
    };
    for (const locale of LOCALES) {
      expect(read(locale).covers, locale).toMatch(messages[locale]);
    }
  });
});

describe('consent permission lines: every scope has the same shape', () => {
  const consent = (locale: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../../../i18n/src/messages/${locale}.json`, import.meta.url),
        'utf8',
      ),
    ).AuthServer.consent;
  const KEYS = [
    'spacesRead',
    'agreementsVote',
    'signalsWrite',
    'questsWrite',
    'spacesCreate',
    'compassWrite',
    'pipelineWrite',
    'coreContributorsWrite',
    'proposalsWrite',
    'offlineAccess',
  ] as const;

  it('title, covers and help for all ten scopes in all 8 languages; the old detail is gone', () => {
    for (const locale of LOCALES) {
      const { scopes } = consent(locale);
      for (const key of KEYS) {
        for (const field of ['title', 'covers', 'help'] as const)
          expect(
            scopes[key][field]?.length,
            `${locale}.${key}.${field}`,
          ).toBeGreaterThan(0);
        expect(scopes[key].detail, `${locale}.${key}`).toBeUndefined();
        // The title is a short line: it has to fit on one line of a phone.
        expect(
          scopes[key].title.length,
          `${locale}.${key}`,
        ).toBeLessThanOrEqual(26);
      }
    }
  });

  it('the Details link has a visible word and accessible names that name the permission', () => {
    for (const locale of LOCALES) {
      const c = consent(locale);
      expect(c.details.length, locale).toBeGreaterThan(0);
      // Short tags for a phone.
      expect(c.writeShort.length, locale).toBeLessThanOrEqual(12);
      expect(c.detailsFor, locale).toContain('{subject}');
      expect(c.detailsWarned, locale).toContain('{subject}');
      // The accessible name starts with the visible word.
      expect(c.detailsFor.startsWith(c.details), locale).toBe(true);
      expect(c.detailsWarned.startsWith(c.details), locale).toBe(true);
    }
  });
});
