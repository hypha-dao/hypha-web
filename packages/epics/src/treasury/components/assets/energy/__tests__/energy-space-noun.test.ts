import { describe, expect, it } from 'vitest';

import { energySpaceNoun } from '../energy-space-noun';

const labels = {
  space: 'Space',
  community: 'Community',
  organisation: 'Organisation',
  ecosystem: 'Ecosystem',
};

describe('energySpaceNoun', () => {
  it('uses Space when the setting is missing', () => {
    expect(energySpaceNoun(undefined, 'en', labels)).toBe('Space');
    expect(energySpaceNoun({}, 'en', labels)).toBe('Space');
  });

  it('uses the preset chosen in space settings', () => {
    expect(energySpaceNoun({ noun: { kind: 'community' } }, 'en', labels)).toBe(
      'Community',
    );
    expect(
      energySpaceNoun({ noun: { kind: 'organisation' } }, 'fr', labels),
    ).toBe('Organisation');
    expect(energySpaceNoun({ noun: { kind: 'ecosystem' } }, 'en', labels)).toBe(
      'Ecosystem',
    );
  });

  it('uses the custom word for Other, then Space when it is blank', () => {
    expect(
      energySpaceNoun(
        { noun: { kind: 'other', custom: { en: 'Hub', de: 'Netz' } } },
        'de',
        labels,
      ),
    ).toBe('Netz');
    expect(
      energySpaceNoun(
        { noun: { kind: 'other', custom: { en: 'Hub' } } },
        'pt',
        labels,
      ),
    ).toBe('Hub');
    expect(
      energySpaceNoun({ noun: { kind: 'other', custom: {} } }, 'en', labels),
    ).toBe('Space');
  });
});
