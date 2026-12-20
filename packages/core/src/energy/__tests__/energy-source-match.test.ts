import { describe, expect, it } from 'vitest';
import { stringToHex } from 'viem';

import {
  energySourceNamesMatch,
  isBatteryEnergySource,
  matchEnergySourceByName,
  normalizeEnergySourceName,
  scoreEnergySourceMatch,
} from '../energy-source-match';

const school = {
  sourceId: stringToHex('PONTA_SCHOOL_PV', { size: 32 }),
  sourceLabel: 'PONTA_SCHOOL_PV',
  sourceDisplayName: 'Ponta do Sol School Solar',
};
const apartment = {
  sourceId: stringToHex('PONTA_APT_PV', { size: 32 }),
  sourceLabel: 'PONTA_APT_PV',
  sourceDisplayName: 'Ponta Apartment Solar',
};
const battery = {
  sourceId: stringToHex('PONTA_COMMUNITY_BATTERY', { size: 32 }),
  sourceLabel: 'PONTA_COMMUNITY_BATTERY',
  sourceDisplayName: 'Ponta Community Battery',
};

describe('energy source name matching', () => {
  it('normalizes underscores and extra spaces', () => {
    expect(normalizeEnergySourceName('PONTA_SCHOOL_PV')).toBe(
      'ponta school pv',
    );
  });

  it('matches Hypha.API sourceName to space source display names', () => {
    expect(energySourceNamesMatch('Ponta do Sol School Solar', school)).toBe(
      true,
    );
    expect(energySourceNamesMatch('Ponta Apartment Solar', apartment)).toBe(
      true,
    );
    expect(energySourceNamesMatch('Ponta Community Battery', battery)).toBe(
      true,
    );
  });

  it('matches decoded bytes32 labels without using the hex id', () => {
    expect(energySourceNamesMatch('Ponta do Sol School Solar', school)).toBe(
      true,
    );
    expect(
      matchEnergySourceByName('Ponta Apartment Solar', [school]),
    ).toBeNull();
  });

  it('picks the unique source among school vs apartment solar', () => {
    const sources = [school, apartment, battery];
    expect(
      matchEnergySourceByName('Ponta do Sol School Solar', sources),
    ).toEqual(school);
    expect(matchEnergySourceByName('Ponta Apartment Solar', sources)).toEqual(
      apartment,
    );
    expect(matchEnergySourceByName('Ponta Community Battery', sources)).toEqual(
      battery,
    );
  });

  it('treats BATTERY type and battery names as discharge, not generation', () => {
    expect(isBatteryEnergySource(battery)).toBe(true);
    expect(isBatteryEnergySource({ ...battery, sourceType: 'BATTERY' })).toBe(
      true,
    );
    expect(isBatteryEnergySource({ ...school, sourceType: 'SOLAR' })).toBe(
      false,
    );
    expect(isBatteryEnergySource(school)).toBe(false);
  });

  it('does not match a series onto two equally likely sources', () => {
    expect(
      matchEnergySourceByName('Solar', [
        { ...school, sourceDisplayName: 'Solar A' },
        { ...apartment, sourceDisplayName: 'Solar B' },
      ]),
    ).toBeNull();
  });

  it('scores an exact later alias above a substring on an earlier name', () => {
    const source = {
      ...apartment,
      sourceDisplayName: 'Solar',
      sourceLabel: 'Ponta Apartment Solar',
    };
    expect(scoreEnergySourceMatch('Ponta Apartment Solar', source)).toBe(100);
    expect(scoreEnergySourceMatch('Ponta Apartment Solar', school)).toBe(0);

    const genericSolar = {
      ...school,
      sourceDisplayName: 'Solar',
      sourceLabel: 'SOLAR',
    };
    expect(
      matchEnergySourceByName('Ponta Apartment Solar', [
        genericSolar,
        apartment,
      ]),
    ).toEqual(apartment);
  });
});
