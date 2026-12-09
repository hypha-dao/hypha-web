import { describe, expect, it } from 'vitest';

import { WL_SPACE_HEADER } from '../constants';
import {
  communityForEnergyHome,
  mappedHostSpaceSlug,
  spacesForEnergyHome,
} from '../energy-home-scope';

const req = (headers: Record<string, string>) => ({
  headers: new Headers(headers),
});
const SPACES = [
  { id: 1, slug: 'own' },
  { id: 2, slug: 'other' },
  { id: 3, slug: null },
];
const ROW = { spaceSlug: 'own', settleAmount: '1.00', bank: { iban: 'x' } };

describe('energy home on a mapped host', () => {
  it('reads the host Space from the header; none on the main app', () => {
    expect(mappedHostSpaceSlug(req({ [WL_SPACE_HEADER]: 'own' }))).toBe('own');
    expect(mappedHostSpaceSlug(req({ [WL_SPACE_HEADER]: '  ' }))).toBeNull();
    expect(mappedHostSpaceSlug(req({}))).toBeNull();
  });

  it('keeps only the host Space on a host, every Space on the main app', () => {
    expect(spacesForEnergyHome(SPACES, 'own')).toEqual([SPACES[0]]);
    expect(spacesForEnergyHome(SPACES, 'missing')).toEqual([]);
    expect(spacesForEnergyHome(SPACES, null)).toEqual(SPACES);
  });

  it('drops the bank block on a host only, and keeps the rest of the row', () => {
    expect(communityForEnergyHome(ROW, 'own')).toEqual({ ...ROW, bank: null });
    expect(communityForEnergyHome(ROW, null)).toBe(ROW);
  });
});
