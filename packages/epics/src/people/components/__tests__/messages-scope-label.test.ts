import { describe, expect, it } from 'vitest';

import { messagesScopeSpaceLabel } from '../messages-scope-label';

const labels = {
  space: 'Dieser Space',
  community: 'Diese Community',
  organisation: 'Diese Organisation',
  ecosystem: 'Dieses Ökosystem',
  custom: (noun: string) => `Dieser ${noun}`,
};

describe('messagesScopeSpaceLabel', () => {
  it('uses the catalogue phrase for Space and a blank Other', () => {
    expect(
      messagesScopeSpaceLabel({
        kind: 'space',
        customWord: '',
        locale: 'de',
        labels,
      }),
    ).toBe('Dieser Space');
    expect(
      messagesScopeSpaceLabel({
        kind: 'other',
        customWord: ' ',
        locale: 'de',
        labels,
      }),
    ).toBe('Dieser Space');
  });

  it('keeps a custom word that matches a preset spelling', () => {
    expect(
      messagesScopeSpaceLabel({
        kind: 'other',
        customWord: 'espace',
        locale: 'de',
        labels,
      }),
    ).toBe('Dieser Espace');
    expect(
      messagesScopeSpaceLabel({
        kind: 'other',
        customWord: 'space',
        locale: 'en',
        labels: { ...labels, custom: (noun) => `This ${noun}` },
      }),
    ).toBe('This Space');
  });

  it('uses the preset catalogue for community', () => {
    expect(
      messagesScopeSpaceLabel({
        kind: 'community',
        customWord: '',
        locale: 'de',
        labels,
      }),
    ).toBe('Diese Community');
  });
});
