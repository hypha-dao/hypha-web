import { describe, expect, it } from 'vitest';
import {
  normalizeSpaceScreenLayout,
  resolveSpaceNounCopy,
  resolveSpaceNounLabel,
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
    expect(copy.messagesTitle).toBe('Messages de la communauté');
  });

  it('names messages after the chosen word', () => {
    expect(resolveSpaceNounCopy({ kind: 'space' }, 'en').messagesTitle).toBe(
      'Space messages',
    );
    expect(
      resolveSpaceNounCopy({ kind: 'organisation' }, 'en').messagesTitle,
    ).toBe('Organisation messages');
    expect(
      resolveSpaceNounCopy({ kind: 'other', custom: { en: 'circle' } }, 'en')
        .messagesTitle,
    ).toBe('Circle messages');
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
