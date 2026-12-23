import { describe, expect, it } from 'vitest';
import {
  bioregionFor,
  energyAddressStepBlocked,
  energyHomeStepBlocked,
  energyShareStepBlocked,
  findCommunity,
  spaceSlugFromAuthReturnPath,
  suggestAddresses,
} from '../energy-community-onboarding';

describe('spaceSlugFromAuthReturnPath', () => {
  it('reads the space slug from a dho return path', () => {
    expect(
      spaceSlugFromAuthReturnPath('/en/dho/parc-lumen/overview?invite=share'),
    ).toBe('parc-lumen');
  });

  it('returns null when there is no space path', () => {
    expect(spaceSlugFromAuthReturnPath('/en/home')).toBeNull();
    expect(spaceSlugFromAuthReturnPath(null)).toBeNull();
  });
});

describe('findCommunity', () => {
  it('matches a known street regardless of house number typing', () => {
    expect(findCommunity('lumenstraat 3')?.community).toBe(
      'Parc Lumen · Antwerp',
    );
    expect(findCommunity('Rue Verte')?.community).toBe('Rue Verte · Brussels');
  });

  it('needs at least three characters', () => {
    expect(findCommunity('lu')).toBeNull();
  });
});

describe('bioregionFor', () => {
  it('names the citizen community after the address bioregion', () => {
    expect(bioregionFor('Korte Meer 12, 9000 Ghent').community).toBe(
      'Leie-Schelde citizen community',
    );
    expect(bioregionFor('somewhere unknown').region).toBe('Flanders');
  });
});

describe('suggestAddresses', () => {
  it('ranks prefix matches first', () => {
    const suggestions = suggestAddresses('Lumen');
    expect(suggestions[0]).toContain('Lumenstraat');
  });
});

describe('energy step gates', () => {
  it('blocks a short address', () => {
    expect(energyAddressStepBlocked('ab')).toBe(true);
    expect(energyAddressStepBlocked('abc')).toBe(false);
  });

  it('waits for a battery model when the home has a battery', () => {
    expect(
      energyHomeStepBlocked({ roof: 'no', battery: 'yes', batteryModel: '' }),
    ).toBe(true);
    expect(
      energyHomeStepBlocked({
        roof: 'no',
        battery: 'yes',
        batteryModel: 'unknown',
      }),
    ).toBe(false);
  });

  it('asks for surplus only when the home can produce', () => {
    expect(
      energyShareStepBlocked({
        share: 'none',
        bringOwn: '',
        hasProduction: true,
      }),
    ).toBe(true);
    expect(
      energyShareStepBlocked({
        share: 'none',
        bringOwn: '',
        hasProduction: false,
      }),
    ).toBe(false);
  });
});
