import { describe, expect, it } from 'vitest';

import { messagesScopeSpaceLabel } from '../messages-scope-label';

const labels = {
  space: 'Space-Nachrichten',
  community: 'Community-Nachrichten',
  organisation: 'Organisations-Nachrichten',
  ecosystem: 'Ökosystem-Nachrichten',
  custom: (noun: string) => `${noun}-Nachrichten`,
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
    ).toBe('Space-Nachrichten');
    expect(
      messagesScopeSpaceLabel({
        kind: 'other',
        customWord: ' ',
        locale: 'de',
        labels,
      }),
    ).toBe('Space-Nachrichten');
  });

  it('keeps a custom word that matches a preset spelling', () => {
    expect(
      messagesScopeSpaceLabel({
        kind: 'other',
        customWord: 'espace',
        locale: 'de',
        labels,
      }),
    ).toBe('Espace-Nachrichten');
    expect(
      messagesScopeSpaceLabel({
        kind: 'other',
        customWord: 'space',
        locale: 'en',
        labels: { ...labels, custom: (noun) => `${noun} messages` },
      }),
    ).toBe('Space messages');
  });

  it('uses the preset catalogue for community', () => {
    expect(
      messagesScopeSpaceLabel({
        kind: 'community',
        customWord: '',
        locale: 'de',
        labels,
      }),
    ).toBe('Community-Nachrichten');
  });
});
