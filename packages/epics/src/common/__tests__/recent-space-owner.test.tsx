// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({
  userId: null as string | null,
  isLoading: false,
  isLoggingOut: false,
  pathname: '/en/home',
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    isAuthenticated: Boolean(session.userId),
    isLoading: session.isLoading,
    isLoggingOut: session.isLoggingOut,
    user: session.userId ? { id: session.userId } : null,
  }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => session.pathname,
}));

import {
  preferredSpaceSlug,
  reconcileRecentSpaceOwner,
} from '../app-navigation-session';
import {
  RECENT_SPACE_ANONYMOUS_OWNER,
  readLastActiveSpaceSlug,
  readRecentSpaceOwner,
  readRecentSpaceSlugs,
  subscribeRecentSpaceSlugs,
  syncRecentSpacesForActiveSlug,
  writeRecentSpaceOwner,
  writeRecentSpaceSlugs,
} from '../recent-space-history';
import { RecentSpaceHistoryTracker } from '../recent-space-history-tracker';

const A = 'did:privy:member-a';
const B = 'did:privy:member-b';
/** The shortcuts the first account left in the menu, in the QA round. */
const SPACES_OF_A = [
  'vault-test',
  'space-q',
  'clean-space-b',
  'vlad-sandbox',
  'hypha-energy-general-assembly',
];

/** A's history as the app leaves it: the list, the last space, this tab's screen. */
function storeHistoryOfA(owner: string | null = A) {
  writeRecentSpaceSlugs(SPACES_OF_A);
  syncRecentSpacesForActiveSlug('vault-test');
  window.sessionStorage.setItem(
    'hypha.lastSpaceScreen',
    JSON.stringify({ slug: 'vault-test', path: '/en/dho/vault-test/overview' }),
  );
  if (owner) writeRecentSpaceOwner(owner);
}

const nothingLeft = () => {
  expect(readRecentSpaceSlugs()).toEqual([]);
  expect(readLastActiveSpaceSlug()).toBeNull();
  expect(window.sessionStorage.getItem('hypha.lastSpaceScreen')).toBeNull();
  // Nothing to reopen either: the app root would not land in A's space.
  expect(preferredSpaceSlug()).toBeNull();
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  session.userId = null;
  session.isLoading = false;
  session.isLoggingOut = false;
  session.pathname = '/en/home';
});
afterEach(cleanup);

describe('reconcileRecentSpaceOwner', () => {
  it("keeps a member's history while that member stays signed in", () => {
    storeHistoryOfA();
    expect(reconcileRecentSpaceOwner(A)).toBe(false);
    expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_A);
    expect(readRecentSpaceOwner()).toBe(A);
  });

  it('drops it when that member is signed out', () => {
    storeHistoryOfA();
    expect(reconcileRecentSpaceOwner(null)).toBe(true);
    nothingLeft();
    expect(readRecentSpaceOwner()).toBe(RECENT_SPACE_ANONYMOUS_OWNER);
  });

  it('drops it when another member is signed in, and makes the history theirs', () => {
    storeHistoryOfA();
    expect(reconcileRecentSpaceOwner(B)).toBe(true);
    nothingLeft();
    expect(readRecentSpaceOwner()).toBe(B);
  });

  it('keeps what the signed-out visitor opened when they sign in', () => {
    reconcileRecentSpaceOwner(null);
    syncRecentSpacesForActiveSlug('a-public-space');
    expect(reconcileRecentSpaceOwner(B)).toBe(false);
    expect(readRecentSpaceSlugs()).toEqual(['a-public-space']);
    expect(readRecentSpaceOwner()).toBe(B);
  });

  it("takes a history stored before owners were recorded as the signed-in member's", () => {
    storeHistoryOfA(null);
    expect(readRecentSpaceOwner()).toBeNull();
    expect(reconcileRecentSpaceOwner(A)).toBe(false);
    expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_A);
    expect(readRecentSpaceOwner()).toBe(A);
  });

  it('drops a history stored before owners were recorded when nobody is signed in', () => {
    storeHistoryOfA(null);
    expect(reconcileRecentSpaceOwner(null)).toBe(true);
    nothingLeft();
  });
});

describe('RecentSpaceHistoryTracker, the shortcuts in the left menu', () => {
  /** What the menu would list: it follows the stored history as it changes. */
  function menu() {
    const shown: string[][] = [];
    const stop = subscribeRecentSpaceSlugs((slugs) => shown.push(slugs));
    return { shown, stop };
  }

  it("are gone the moment A's sign-out starts, stay gone while signed out, and are not B's", () => {
    session.userId = A;
    storeHistoryOfA();
    const view = render(<RecentSpaceHistoryTracker />);
    expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_A);
    const { shown, stop } = menu();

    // Logout in the profile menu: the session is still there for a moment.
    session.isLoggingOut = true;
    view.rerender(<RecentSpaceHistoryTracker />);
    nothingLeft();
    // The menu is told, so it empties without a reload.
    expect(shown).toEqual([[]]);

    // Signed out.
    session.userId = null;
    session.isLoggingOut = false;
    view.rerender(<RecentSpaceHistoryTracker />);
    nothingLeft();

    // B signs in, with no reload: none of A's spaces.
    session.userId = B;
    view.rerender(<RecentSpaceHistoryTracker />);
    nothingLeft();
    expect(readRecentSpaceOwner()).toBe(B);

    // What B opens is B's.
    session.pathname = '/en/dho/a-space-of-b/overview';
    view.rerender(<RecentSpaceHistoryTracker />);
    expect(readRecentSpaceSlugs()).toEqual(['a-space-of-b']);
    for (const slugs of shown) {
      expect(slugs.filter((slug) => SPACES_OF_A.includes(slug))).toEqual([]);
    }
    stop();
  });

  it('are dropped when the session ends without a sign-out here', () => {
    session.userId = A;
    storeHistoryOfA();
    const view = render(<RecentSpaceHistoryTracker />);

    // Signed out in another tab, or the session ran out.
    session.userId = null;
    view.rerender(<RecentSpaceHistoryTracker />);
    nothingLeft();
  });

  it('are dropped when the page is opened signed out after A was here', () => {
    storeHistoryOfA();
    render(<RecentSpaceHistoryTracker />);
    nothingLeft();
  });

  it('are dropped when the page is opened by B after A was here', () => {
    storeHistoryOfA();
    session.userId = B;
    render(<RecentSpaceHistoryTracker />);
    nothingLeft();
    expect(readRecentSpaceOwner()).toBe(B);
  });

  it('are kept when the page is opened again by A', () => {
    storeHistoryOfA();
    session.userId = A;
    render(<RecentSpaceHistoryTracker />);
    expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_A);
    expect(readLastActiveSpaceSlug()).toBe('vault-test');
  });

  it('are left alone while it is not known yet who is signed in', () => {
    storeHistoryOfA();
    session.isLoading = true;
    const view = render(<RecentSpaceHistoryTracker />);
    expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_A);

    session.isLoading = false;
    session.userId = A;
    view.rerender(<RecentSpaceHistoryTracker />);
    expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_A);
  });

  it('do not take back the space that was open when A signed out', () => {
    session.userId = A;
    session.pathname = '/en/dho/vault-test/overview';
    storeHistoryOfA();
    const view = render(<RecentSpaceHistoryTracker />);

    session.isLoggingOut = true;
    view.rerender(<RecentSpaceHistoryTracker />);
    nothingLeft();
  });

  it('start again as a new list of A when the sign-out fails', () => {
    session.userId = A;
    storeHistoryOfA();
    const view = render(<RecentSpaceHistoryTracker />);
    session.isLoggingOut = true;
    view.rerender(<RecentSpaceHistoryTracker />);

    // The session did not end: A is still signed in, and starts a new list.
    session.isLoggingOut = false;
    view.rerender(<RecentSpaceHistoryTracker />);
    expect(readRecentSpaceSlugs()).toEqual([]);
    expect(readRecentSpaceOwner()).toBe(A);
  });
});
