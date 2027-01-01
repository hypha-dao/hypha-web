// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  lastVisitedSpaceSlug,
  noteSpaceScreenVisit,
  rootEntryPath,
  spacesTabHref,
} from '../app-navigation-session';
import {
  readLastActiveSpaceSlug,
  setRecentSpaceOwner,
  syncRecentSpacesForActiveSlug,
} from '../recent-space-history';

/** The signed-in member. The visit history is theirs, stored under their id. */
const MEMBER = 'did:privy:member';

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
  setRecentSpaceOwner(MEMBER);
}

function readSource(relativeToRepoRoot: string) {
  const repoRoot = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../..',
  );
  return readFileSync(join(repoRoot, relativeToRepoRoot), 'utf8');
}

describe('nav Spaces button', () => {
  it('desktop nav always links to the My spaces list', () => {
    const source = readSource(
      'packages/epics/src/people/components/button-profile.connected.tsx',
    );
    expect(source).not.toContain('spacesTabHref');
    expect(source).toContain('href: `/${langCode}/my-spaces`');
  });

  it('mobile tab always links to the My spaces list', () => {
    const source = readSource(
      'packages/epics/src/people/components/mobile-tab-bar.tsx',
    );
    expect(source).not.toContain('spacesTabHref');
    expect(source).toContain('const spacesHref = `/${lang}/my-spaces`;');
  });

  it('stays active on the list and inside a space', () => {
    const tabBar = readSource(
      'packages/epics/src/people/components/mobile-tab-bar.tsx',
    );
    expect(tabBar).toContain(
      "(segmentActive(pathname, 'my-spaces') || segmentActive(pathname, 'dho'))",
    );
  });

  it('prefetches the My spaces list', () => {
    const source = readSource('apps/web/src/components/prefetch-main-tabs.tsx');
    expect(source).toContain("'my-spaces',");
  });
});

// The Focus/Expanded layout switch still returns to the last space.
describe('spacesTabHref (layout switch)', () => {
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

  it('opens the only membership on overview when no screen was stored', () => {
    expect(spacesTabHref({ lang: 'en', membershipSlugs: ['hypha'] })).toBe(
      '/en/dho/hypha/overview',
    );
  });

  it('reopens the last real screen for a membership', () => {
    window.sessionStorage.setItem(
      'hypha.lastSpaceScreen',
      JSON.stringify({ path: '/en/dho/alpha/messages' }),
    );
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['hypha', 'alpha', 'beta'],
      }),
    ).toBe('/en/dho/alpha/messages');
  });

  it('prefers the last visited membership overview when still a member', () => {
    window.sessionStorage.setItem(
      'hypha.lastSpaceScreen',
      JSON.stringify({ path: '/en/dho/alpha/overview' }),
    );
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['hypha', 'alpha', 'beta'],
      }),
    ).toBe('/en/dho/alpha/overview');
  });

  it('prefers the space last opened over the first membership', () => {
    window.localStorage.setItem(
      `hypha:last-active-space-slug:${MEMBER}`,
      'alpha',
    );
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'alpha', 'hypha'],
      }),
    ).toBe('/en/dho/alpha/overview');
  });

  it('the space on screen wins over a stored one', () => {
    window.localStorage.setItem(
      `hypha:last-active-space-slug:${MEMBER}`,
      'alpha',
    );
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'alpha', 'beta'],
        currentSlug: 'beta',
      }),
    ).toBe('/en/dho/beta/overview');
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
    ).toBe('/fr/dho/hypha/overview');
  });

  it('rewrites a stored screen to the active locale', () => {
    window.sessionStorage.setItem(
      'hypha.lastSpaceScreen',
      JSON.stringify({ path: '/en/dho/alpha/messages' }),
    );
    expect(
      spacesTabHref({
        lang: 'pt',
        membershipSlugs: ['alpha'],
      }),
    ).toBe('/pt/dho/alpha/messages');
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

describe('noteSpaceScreenVisit', () => {
  beforeEach(installLocalStorage);
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('records the space under a settings overlay so save cannot return to the previous space', () => {
    noteSpaceScreenVisit('/en/dho/hypha-platform/overview');
    expect(lastVisitedSpaceSlug()).toBe('hypha-platform');

    noteSpaceScreenVisit('/en/dho/vault-test/overview/space-configuration');
    expect(lastVisitedSpaceSlug()).toBe('vault-test');
    expect(window.sessionStorage.getItem('hypha.lastSpaceScreen')).toBe(
      JSON.stringify({ path: '/en/dho/vault-test/overview' }),
    );
  });

  it('does not treat the settings overlay itself as the last screen', () => {
    noteSpaceScreenVisit(
      '/en/dho/vault-test/agreements/select-settings-action',
    );
    expect(window.sessionStorage.getItem('hypha.lastSpaceScreen')).toBe(
      JSON.stringify({ path: '/en/dho/vault-test/agreements' }),
    );
  });
});

describe('rootEntryPath', () => {
  beforeEach(installLocalStorage);
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('opens Network when no space has been opened and there are no memberships', () => {
    expect(rootEntryPath('en')).toBe('/en/network');
    expect(rootEntryPath('pt')).toBe('/pt/network');
  });

  it('ignores visit history when signed out', () => {
    syncRecentSpacesForActiveSlug('hypha');
    expect(
      rootEntryPath('en', {
        includeVisitHistory: false,
        membershipSlugs: [],
      }),
    ).toBe('/en/network');
  });

  it('opens the first membership when no space has been opened', () => {
    expect(
      rootEntryPath('en', {
        membershipSlugs: ['commercial-energy-hub-demo', 'hypha'],
      }),
    ).toBe('/en/dho/commercial-energy-hub-demo/overview');
  });

  it('opens the space last opened, not the first membership', () => {
    syncRecentSpacesForActiveSlug('hypha');
    expect(
      rootEntryPath('de', {
        membershipSlugs: ['commercial-energy-hub-demo', 'hypha'],
      }),
    ).toBe('/de/dho/hypha/overview');
  });

  it('keeps that space after the member leaves it', () => {
    syncRecentSpacesForActiveSlug('hypha');
    syncRecentSpacesForActiveSlug(null);
    expect(readLastActiveSpaceSlug()).toBe('hypha');
    expect(rootEntryPath('en')).toBe('/en/dho/hypha/overview');
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'hypha'],
      }),
    ).toBe('/en/dho/hypha/overview');
  });

  it('ignores a stored slug that is not a space id', () => {
    window.localStorage.setItem(
      `hypha:last-active-space-slug:${MEMBER}`,
      '../network',
    );
    expect(rootEntryPath('en')).toBe('/en/network');
  });

  it('accepts slugs that space creation allows, including double hyphens', () => {
    window.localStorage.setItem(
      `hypha:last-active-space-slug:${MEMBER}`,
      'alpha--beta',
    );
    expect(rootEntryPath('en')).toBe('/en/dho/alpha--beta/overview');
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['hypha', 'alpha--beta'],
        currentSlug: null,
      }),
    ).toBe('/en/dho/alpha--beta/overview');
  });

  it('uses the visit history when the last-opened mark was cleared', () => {
    window.localStorage.setItem(
      `hypha:recent-space-slugs:${MEMBER}`,
      JSON.stringify(['hypha', 'alpha']),
    );
    expect(rootEntryPath('en')).toBe('/en/dho/hypha/overview');
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'hypha'],
      }),
    ).toBe('/en/dho/hypha/overview');
  });

  it('opens a visited public space, and the layout switch skips it for a membership', () => {
    window.localStorage.setItem(
      `hypha:recent-space-slugs:${MEMBER}`,
      JSON.stringify(['public-space', 'hypha']),
    );
    expect(rootEntryPath('en')).toBe('/en/dho/public-space/overview');
    expect(
      spacesTabHref({
        lang: 'en',
        membershipSlugs: ['commercial-energy-hub-demo', 'hypha'],
      }),
    ).toBe('/en/dho/hypha/overview');
  });
});
