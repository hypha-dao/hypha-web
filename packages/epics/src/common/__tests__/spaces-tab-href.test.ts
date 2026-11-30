// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { lastVisitedSpaceSlug, spacesTabHref } from '../app-navigation-session';

describe('spacesTabHref', () => {
  afterEach(() => {
    window.sessionStorage.clear();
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
  afterEach(() => {
    window.sessionStorage.clear();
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
