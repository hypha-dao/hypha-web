import { describe, expect, it } from 'vitest';
import { dealWriteFields } from '../../features/pipeline-fields';
import {
  COUNTRY_GROUPS,
  countryDisplayName,
  countryMatchesSearch,
  currencyForCountry,
  listPipelineCountries,
  regionForCountry,
} from '../constants';
import { schemaCreateDeal, schemaDealFiltersQuery } from '../validation';

function allCountryCodes(): string[] {
  return Object.values(COUNTRY_GROUPS).flat();
}

describe('Pipeline country options', () => {
  it('includes GB and the reserved EU code once each', () => {
    const codes = allCountryCodes();
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.filter((code) => code === 'GB')).toEqual(['GB']);
    expect(codes.filter((code) => code === 'EU')).toEqual(['EU']);
  });

  it('lists countries alphabetically by display name in every app locale', () => {
    for (const locale of ['en', 'pt', 'es', 'fr', 'de'] as const) {
      const listed = listPipelineCountries(locale);
      const names = listed.map((country) => country.name);
      expect(listed.find((country) => country.code === 'GB')?.name).toBe('UK');
      expect(names).toEqual(
        [...names].sort((a, b) =>
          a.localeCompare(b, locale, { sensitivity: 'base' }),
        ),
      );
      expect(listed.map((country) => country.code)).toEqual(
        expect.arrayContaining(['GB', 'EU']),
      );
    }
  });

  it('names GB as UK in every app locale, and EU as European Union', () => {
    for (const locale of ['en', 'pt', 'es', 'fr', 'de'] as const) {
      expect(countryDisplayName('GB', locale)).toBe('UK');
      expect(countryDisplayName('gb', locale)).toBe('UK');
    }
    expect(countryDisplayName('EU', 'en')).toBe('European Union');
    expect(countryDisplayName('eu', 'en')).toBe('European Union');
  });

  it('sorts GB as UK, before Ukraine', () => {
    const listed = listPipelineCountries('en');
    const gb = listed.find((country) => country.code === 'GB');
    expect(gb?.name).toBe('UK');
    const names = listed.map((country) => country.name);
    expect(names.indexOf('UK')).toBeLessThan(names.indexOf('Ukraine'));
  });

  it('suggests UK and European Union regions without changing the region list', () => {
    expect(regionForCountry('GB')).toBe('UK');
    expect(regionForCountry('EU')).toBe('European Union');
  });

  it('uses pound for GB and euro for EU', () => {
    expect(currencyForCountry('GB')).toBe('£');
    expect(currencyForCountry('EU')).toBe('€');
  });

  it('matches GB by displayed UK label, code and common aliases, and EU by code', () => {
    expect(countryMatchesSearch('GB', 'UK', 'UK')).toBe(true);
    expect(countryMatchesSearch('GB', 'UK', 'gb')).toBe(true);
    expect(countryMatchesSearch('GB', 'UK', 'United Kingdom')).toBe(true);
    expect(countryMatchesSearch('GB', 'UK', 'britain')).toBe(true);
    expect(countryMatchesSearch('GB', 'UK', 'Great Britain')).toBe(true);
    expect(countryMatchesSearch('EU', 'European Union', 'EU')).toBe(true);
    expect(countryMatchesSearch('EU', 'European Union', 'european')).toBe(true);
    expect(countryMatchesSearch('UA', 'Ukraine', 'UK')).toBe(true);
    expect(countryMatchesSearch('AT', 'Austria', 'UK')).toBe(false);
    expect(countryMatchesSearch('AT', 'Austria', 'GB')).toBe(false);
  });
});

describe('Pipeline country validation', () => {
  it('accepts GB and EU on create, including lowercase', () => {
    const gb = schemaCreateDeal.safeParse({
      title: 'UK card',
      pipelineSwimlane: 'Sales',
      pipelineStatus: 'Identified',
      country: 'gb',
    });
    const eu = schemaCreateDeal.safeParse({
      title: 'REScoop.eu',
      pipelineSwimlane: 'Partners',
      pipelineStatus: 'Identified',
      country: 'eu',
    });
    expect(gb.success).toBe(true);
    expect(eu.success).toBe(true);
    if (gb.success) expect(gb.data.country).toBe('GB');
    if (eu.success) expect(eu.data.country).toBe('EU');
  });

  it('accepts GB and EU on MCP/feature write fields', () => {
    expect(dealWriteFields.country.parse('GB')).toBe('GB');
    expect(dealWriteFields.country.parse('eu')).toBe('EU');
  });

  it('accepts GB and EU as filter values', () => {
    const parsed = schemaDealFiltersQuery.safeParse({
      country: ['gb', 'EU'],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.country).toEqual(['GB', 'EU']);
  });
});
