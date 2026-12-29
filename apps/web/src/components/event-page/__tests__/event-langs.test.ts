import { describe, expect, it } from 'vitest';
import { chromeLocale, wantedLangs } from '../event-langs';

describe('wantedLangs', () => {
  it('puts the one in the URL before the one of the site', () => {
    expect(wantedLangs('pt', 'fr')).toEqual(['fr', 'pt']);
    expect(wantedLangs('pt', undefined)).toEqual(['pt']);
    expect(wantedLangs('pt', 'PT')).toEqual(['pt']);
    expect(wantedLangs('pt', ['pt-BR', 'de'])).toEqual(['pt-br', 'pt']);
  });

  it('ignores what is not a language', () => {
    expect(wantedLangs('pt', 'fr,de')).toEqual(['pt']);
    expect(wantedLangs('pt', '../x')).toEqual(['pt']);
  });
});

describe('chromeLocale', () => {
  it('is the first wanted one the app has', () => {
    expect(chromeLocale(['fr', 'pt'])).toBe('fr');
    expect(chromeLocale(['ja', 'pt'])).toBe('pt');
    expect(chromeLocale(['pt-br'])).toBe('pt');
    expect(chromeLocale(['ja'])).toBe('en');
  });
});
