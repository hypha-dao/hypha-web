// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  lastVisitedSpaceSlug,
  spacesTabHref,
} from '../app-navigation-session';
import {
  readLastActiveSpaceSlug,
  syncRecentSpacesForActiveSlug,
} from '../recent-space-history';

function installLocalStorage() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: localStorage,
  });
}

describe('spacesTabHref', () => {
  beforeEach(installLocalStorage);
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('falls back to the list when there are no memberships', () => {
    expect(spacesTabHref({ lang: 'en', membershipSlugs: [] })).toBe(
      '/en/my-spaces',
    );
  });

  it('opens the only membership', () => {
    expect(spacesTabHref({ lang: 'en', membershipSlugs: ['hypha'] })).toBe(
      '/en/dho/hypha',
    );
  });

  it('prefers the last visited membership when still a member', () => {
    window.sessionStorage.setItem(
      'hypha.lastSpaceScreen',
      JSON.stringify({ path: '/en/dho/alpha/overview' }),
    );
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['hypha', 'alpha', 'beta'],
      }),
    ).toBe('/en/dho/alpha');
  });

  it('prefers the space last opened over the first membership', () => {
    window.localStorage.setItem('hypha:last-active-space-slug', 'alpha');
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'alpha', 'hypha'],
      }),
    ).toBe('/en/dho/alpha');
  });

  it('the space on screen wins over a stored one', () => {
    window.localStorage.setItem('hypha:last-active-space-slug', 'alpha');
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'alpha', 'beta'],
        currentSlug: 'beta',
      }),
    ).toBe('/en/dho/beta');
  });

  it('skips a last visit that is not a membership', () => {
    window.sessionStorage.setItem(
      'hypha.lastSpaceScreen',
      JSON.stringify({ path: '/en/dho/gone/members' }),
    );
    expect(
      spacesTabHref({
        lang: 'fr',
        membershipSlugs: ['hypha', 'alpha'],
      }),
    ).toBe('/fr/dho/hypha');
  });
});

describe('lastVisitedSpaceSlug', () => {
  beforeEach(installLocalStorage);
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('reads the slug from session storage', () => {
    expect(lastVisitedSpaceSlug()).toBeNull();
    window.sessionStorage.setItem(
      'hypha.lastSpaceScreen',
      JSON.stringify({ path: '/pt/dho/my-space/coherence?signal=a' }),
    );
    expect(lastVisitedSpaceSlug()).toBe('my-space');
  });
});

describe('last opened space for Spaces', () => {
  beforeEach(installLocalStorage);
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('keeps that space after the member leaves it', () => {
    syncRecentSpacesForActiveSlug('hypha');
    syncRecentSpacesForActiveSlug(null);
    expect(readLastActiveSpaceSlug()).toBe('hypha');
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'hypha'],
      }),
    ).toBe('/en/dho/hypha');
  });

  it('uses the visit history when the last-opened mark was cleared', () => {
    window.localStorage.setItem(
      'hypha:recent-space-slugs',
      JSON.stringify(['hypha', 'alpha']),
    );
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'hypha'],
      }),
    ).toBe('/en/dho/hypha');
  });

  it('skips a visited public space for a membership', () => {
    window.localStorage.setItem(
      'hypha:recent-space-slugs',
      JSON.stringify(['public-space', 'hypha']),
    );
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'hypha'],
      }),
    ).toBe('/en/dho/hypha');
  });
});
