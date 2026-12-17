import { describe, expect, it } from 'vitest';
import { SPACE_SCREEN_LABEL_LOCALES } from '../label-locales';
import {
  normalizeSpaceScreenLayout,
  resolveSpaceNounCopy,
  resolveSpaceNounLabel,
  resolveSpaceOverviewTitle,
  sanitizeSpaceNoun,
} from '../screen-layout';

describe('sanitizeSpaceNoun', () => {
  it('defaults to space', () => {
    expect(sanitizeSpaceNoun(undefined)).toEqual({ kind: 'space', custom: {} });
    expect(sanitizeSpaceNoun({ kind: 'nope' })).toEqual({
      kind: 'space',
      custom: {},
    });
  });

  it('keeps other custom text and drops blank locales', () => {
    expect(
      sanitizeSpaceNoun({
        kind: 'other',
        custom: { en: ' guild ', fr: '  ', de: 'Gilde' },
      }),
    ).toEqual({
      kind: 'other',
      custom: { en: 'guild', de: 'Gilde' },
    });
  });
});

describe('resolveSpaceNounCopy', () => {
  it('uses French articles for community', () => {
    const copy = resolveSpaceNounCopy({ kind: 'community' }, 'fr');
    expect(copy.peopleHere).toBe('Dans cette communauté');
    expect(copy.aroundTitle).toBe('Autour de la communauté.');
  });

  it('falls blank other back to the space preset', () => {
    expect(
      resolveSpaceNounCopy({ kind: 'other', custom: {} }, 'en').peopleHere,
    ).toBe('In this space');
  });

  it('builds other copy from the custom word', () => {
    expect(
      resolveSpaceNounCopy({ kind: 'other', custom: { en: 'circle' } }, 'en')
        .peopleHere,
    ).toBe('In this circle');
    expect(
      resolveSpaceNounCopy({ kind: 'other', custom: { fr: 'cercle' } }, 'fr')
        .peopleHere,
    ).toBe('Dans ce cercle');
  });

  it('translates every preset noun in every language', () => {
    for (const locale of SPACE_SCREEN_LABEL_LOCALES) {
      const community = resolveSpaceNounCopy({ kind: 'community' }, locale);
      const organisation = resolveSpaceNounCopy(
        { kind: 'organisation' },
        locale,
      );
      const ecosystem = resolveSpaceNounCopy({ kind: 'ecosystem' }, locale);
      if (locale === 'en') {
        expect(community.peopleHere).toBe('In this community');
      } else {
        expect(community.peopleHere).not.toBe('In this community');
        expect(community.aroundTitle).not.toBe('Around the community.');
        expect(organisation.peopleHere).not.toBe('In this organisation');
        expect(ecosystem.aroundEyebrow).not.toBe('Ecosystem signals');
      }
      expect(community.askSpaceEyebrow).toContain('{name}');
    }
    expect(resolveSpaceNounCopy({ kind: 'community' }, 'nl').peopleHere).toBe(
      'In deze community',
    );
    expect(
      resolveSpaceNounCopy({ kind: 'community' }, 'nl').aroundEyebrow,
    ).toBe('Signalen van de community');
    expect(resolveSpaceNounCopy({ kind: 'organisation' }, 'es').yourSpace).toBe(
      'Tu organización',
    );
  });

  it('wraps a custom word in the language of the viewer', () => {
    expect(
      resolveSpaceNounCopy({ kind: 'other', custom: { nl: 'kring' } }, 'nl')
        .peopleHere,
    ).toBe('In deze kring');
    expect(
      resolveSpaceNounCopy({ kind: 'other', custom: { nl: 'kring' } }, 'de')
        .aroundTitle,
    ).toBe('Rund um den kring.');
  });
});

describe('resolveSpaceOverviewTitle', () => {
  it('replaces Space with the selected name', () => {
    expect(resolveSpaceOverviewTitle({ kind: 'space' }, 'en')).toBe(
      'Space overview',
    );
    expect(resolveSpaceOverviewTitle({ kind: 'community' }, 'en')).toBe(
      'Community overview',
    );
    expect(resolveSpaceOverviewTitle({ kind: 'organisation' }, 'en')).toBe(
      'Organisation overview',
    );
    expect(resolveSpaceOverviewTitle({ kind: 'ecosystem' }, 'fr')).toBe(
      "Aperçu de l'écosystème",
    );
    expect(
      resolveSpaceOverviewTitle(
        { kind: 'other', custom: { en: 'circle' } },
        'en',
      ),
    ).toBe('Circle overview');
    expect(
      resolveSpaceOverviewTitle(
        { kind: 'other', custom: { fr: 'communauté' } },
        'fr',
      ),
    ).toBe('Aperçu : Communauté');
    expect(
      resolveSpaceOverviewTitle(
        { kind: 'other', custom: { es: 'comunidad' } },
        'es',
      ),
    ).toBe('Resumen: Comunidad');
    expect(
      resolveSpaceOverviewTitle(
        { kind: 'other', custom: { pt: 'comunidade' } },
        'pt',
      ),
    ).toBe('Visão geral: Comunidade');
    expect(resolveSpaceOverviewTitle({ kind: 'other', custom: {} }, 'de')).toBe(
      'Space-Übersicht',
    );
  });
});

describe('resolveSpaceNounLabel', () => {
  it('returns the preset label or the custom word', () => {
    const fallbacks = {
      space: 'Space',
      community: 'Community',
      organisation: 'Organisation',
      ecosystem: 'Ecosystem',
    };
    expect(resolveSpaceNounLabel({ kind: 'ecosystem' }, 'en', fallbacks)).toBe(
      'Ecosystem',
    );
    expect(
      resolveSpaceNounLabel(
        { kind: 'other', custom: { en: 'guild' } },
        'fr',
        fallbacks,
      ),
    ).toBe('guild');
  });
});

describe('normalizeSpaceScreenLayout noun', () => {
  it('includes a default noun', () => {
    expect(normalizeSpaceScreenLayout(undefined).noun).toEqual({
      kind: 'space',
      custom: {},
    });
    expect(
      normalizeSpaceScreenLayout({ noun: { kind: 'organisation' } }).noun,
    ).toEqual({ kind: 'organisation', custom: {} });
  });
});
