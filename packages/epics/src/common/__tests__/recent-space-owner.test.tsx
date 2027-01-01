// @vitest-environment jsdom
import { useEffect, useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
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
  lastVisitedSpaceSlug,
  preferredSpaceSlug,
  reconcileRecentSpaceOwner,
  rootEntryPath,
  withholdRecentSpaceHistory,
} from '../app-navigation-session';
import {
  RECENT_SPACE_ANONYMOUS_OWNER,
  currentRecentSpaceOwner,
  readLastActiveSpaceSlug,
  readRecentSpaceSlugs,
  setRecentSpaceOwner,
  subscribeRecentSpaceSlugs,
  syncRecentSpacesForActiveSlug,
  writeRecentSpaceSlugs,
} from '../recent-space-history';
import { RecentSpaceHistoryTracker } from '../recent-space-history-tracker';
import { useRecentSpaceOwner } from '../use-recent-space-owner';

const A = 'did:privy:member-a';
const B = 'did:privy:member-b';
/** The shortcuts the first account had in the menu, in the QA round. */
const SPACES_OF_A = [
  'vault-test',
  'space-q',
  'clean-space-b',
  'vlad-sandbox',
  'hypha-energy-general-assembly',
];
const SPACES_OF_B = ['a-space-of-b', 'another-space-of-b'];

const LAST_SCREEN = 'hypha.lastSpaceScreen';

/** What a member leaves in this browser: the list, the last space, this tab's screen. */
function visitAs(member: string, slugs: string[]) {
  reconcileRecentSpaceOwner(member);
  writeRecentSpaceSlugs(slugs);
  syncRecentSpacesForActiveSlug(slugs[0]);
  window.sessionStorage.setItem(
    LAST_SCREEN,
    JSON.stringify({ path: `/en/dho/${slugs[0]}/overview` }),
  );
}

/**
 * The one history for the whole browser, as the builds before this one left
 * it: under the bare keys, with the owner recorded or (older) not.
 */
function storeSharedHistory(owner: string | null, slugs = SPACES_OF_A) {
  window.localStorage.setItem(
    'hypha:recent-space-slugs',
    JSON.stringify(slugs),
  );
  window.localStorage.setItem('hypha:last-active-space-slug', slugs[0]!);
  if (owner) window.localStorage.setItem('hypha:recent-space-owner', owner);
}

/** A reload: what is in memory is gone, what is in storage stays. */
function reload() {
  cleanup();
  setRecentSpaceOwner(null);
}

const nothingToRead = () => {
  expect(readRecentSpaceSlugs()).toEqual([]);
  expect(readLastActiveSpaceSlug()).toBeNull();
  // Nothing to reopen either: the app root would not land in a member's space.
  expect(preferredSpaceSlug()).toBeNull();
  expect(rootEntryPath('en')).toBe('/en/network');
};

const historyOfA = () => {
  expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_A);
  expect(readLastActiveSpaceSlug()).toBe('vault-test');
  expect(rootEntryPath('en')).toBe('/en/dho/vault-test/overview');
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  setRecentSpaceOwner(null);
  session.userId = null;
  session.isLoading = false;
  session.isLoggingOut = false;
  session.pathname = '/en/home';
});
afterEach(cleanup);

describe('the visit history, one per owner', () => {
  it('is nobody’s until it is known who is here: nothing is read, nothing is recorded', () => {
    visitAs(A, SPACES_OF_A);
    withholdRecentSpaceHistory();
    expect(currentRecentSpaceOwner()).toBeNull();
    nothingToRead();

    expect(syncRecentSpacesForActiveSlug('opened-meanwhile')).toEqual([]);
    writeRecentSpaceSlugs(['written-meanwhile']);
    reconcileRecentSpaceOwner(A);
    historyOfA();
  });

  it('gives a member their own back after they signed out and in again', () => {
    visitAs(A, SPACES_OF_A);

    reconcileRecentSpaceOwner(null);
    nothingToRead();

    reconcileRecentSpaceOwner(A);
    historyOfA();
  });

  it('never gives it to another member, who has their own', () => {
    visitAs(A, SPACES_OF_A);

    reconcileRecentSpaceOwner(B);
    nothingToRead();
    expect(lastVisitedSpaceSlug()).toBeNull();

    visitAs(B, SPACES_OF_B);
    expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_B);

    reconcileRecentSpaceOwner(A);
    historyOfA();
    reconcileRecentSpaceOwner(B);
    expect(readRecentSpaceSlugs()).toEqual(SPACES_OF_B);
    expect(readLastActiveSpaceSlug()).toBe('a-space-of-b');
  });

  it('keeps what the signed-out visitor opened for the member who then signs in', () => {
    visitAs(B, SPACES_OF_B);
    reconcileRecentSpaceOwner(null);
    syncRecentSpacesForActiveSlug('a-public-space');
    expect(readRecentSpaceSlugs()).toEqual(['a-public-space']);

    reconcileRecentSpaceOwner(B);
    expect(readRecentSpaceSlugs()).toEqual(['a-public-space', ...SPACES_OF_B]);
    expect(readLastActiveSpaceSlug()).toBe('a-public-space');

    // It is B's now, not the next visitor's.
    reconcileRecentSpaceOwner(null);
    nothingToRead();
  });

  it('tells the menus when the owner changes', () => {
    visitAs(A, SPACES_OF_A);
    const shown: string[][] = [];
    const stop = subscribeRecentSpaceSlugs((slugs) => shown.push(slugs));

    withholdRecentSpaceHistory({ leaving: true });
    reconcileRecentSpaceOwner(null);
    reconcileRecentSpaceOwner(A);
    // What it is now, then: leaving, signed out, A signed in again.
    expect(shown).toEqual([SPACES_OF_A, [], [], SPACES_OF_A]);
    stop();
  });

  it('takes this tab’s last screen away from a member who leaves', () => {
    visitAs(A, SPACES_OF_A);
    expect(lastVisitedSpaceSlug()).toBe('vault-test');

    withholdRecentSpaceHistory({ leaving: true });
    expect(lastVisitedSpaceSlug()).toBeNull();
  });

  it('keeps this tab’s last screen through a reload by the same member', () => {
    visitAs(A, SPACES_OF_A);
    reload();
    withholdRecentSpaceHistory();
    reconcileRecentSpaceOwner(A);
    expect(lastVisitedSpaceSlug()).toBe('vault-test');
  });
});

describe('shortcuts saved by an earlier build (one history for the whole browser)', () => {
  it('saved with their owner: they are that member’s again', () => {
    storeSharedHistory(A);
    reconcileRecentSpaceOwner(A);
    historyOfA();
    expect(window.localStorage.getItem('hypha:recent-space-slugs')).toBeNull();
    expect(window.localStorage.getItem('hypha:recent-space-owner')).toBeNull();
  });

  it('saved with their owner: kept for that member while somebody else is here', () => {
    storeSharedHistory(A);
    reconcileRecentSpaceOwner(B);
    nothingToRead();
    reconcileRecentSpaceOwner(null);
    nothingToRead();

    reconcileRecentSpaceOwner(A);
    historyOfA();
  });

  it('saved by the signed-out visitor: they go to the member who signs in', () => {
    storeSharedHistory(RECENT_SPACE_ANONYMOUS_OWNER, ['a-public-space']);
    reconcileRecentSpaceOwner(B);
    expect(readRecentSpaceSlugs()).toEqual(['a-public-space']);
  });

  it('saved before owners were recorded: they are the signed-in member’s', () => {
    storeSharedHistory(null);
    reconcileRecentSpaceOwner(A);
    historyOfA();
  });

  it('saved before owners were recorded, and nobody is signed in: dropped', () => {
    storeSharedHistory(null);
    reconcileRecentSpaceOwner(null);
    nothingToRead();
    // Not kept for whoever signs in next either.
    reconcileRecentSpaceOwner(B);
    nothingToRead();
    expect(window.localStorage.getItem('hypha:recent-space-slugs')).toBeNull();
  });
});

/** The left menu: it lists the history it reads, and follows it as it changes. */
function Menu() {
  const [slugs, setSlugs] = useState(() => readRecentSpaceSlugs());
  useEffect(() => subscribeRecentSpaceSlugs(setSlugs), []);
  return <ul data-testid="shortcuts">{slugs.join(' ')}</ul>;
}

/** A screen that reads the last space while rendering, like the app root. */
function Reopen() {
  useRecentSpaceOwner();
  return <p data-testid="reopen">{preferredSpaceSlug() ?? 'none'}</p>;
}

function App() {
  return (
    <>
      <Menu />
      <Reopen />
      <RecentSpaceHistoryTracker />
    </>
  );
}

const shortcuts = () => screen.getByTestId('shortcuts').textContent ?? '';
const reopen = () => screen.getByTestId('reopen').textContent;

describe('RecentSpaceHistoryTracker, the shortcuts in the left menu', () => {
  it('each account gets its own back across sign-out and sign-in, with no reload', () => {
    visitAs(A, SPACES_OF_A);
    visitAs(B, SPACES_OF_B);
    reload();
    session.userId = A;
    const view = render(<App />);
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
    expect(reopen()).toBe('vault-test');

    // Logout in the profile menu: the session is still there for a moment.
    session.isLoggingOut = true;
    view.rerender(<App />);
    expect(shortcuts()).toBe('');
    expect(reopen()).toBe('none');
    nothingToRead();

    // Signed out.
    session.userId = null;
    session.isLoggingOut = false;
    view.rerender(<App />);
    expect(shortcuts()).toBe('');
    nothingToRead();

    // B signs in: B's own, none of A's.
    session.userId = B;
    view.rerender(<App />);
    expect(shortcuts()).toBe(SPACES_OF_B.join(' '));
    expect(reopen()).toBe('a-space-of-b');

    // What B opens now is B's.
    session.pathname = '/en/dho/a-third-space-of-b/overview';
    view.rerender(<App />);
    expect(shortcuts()).toBe(['a-third-space-of-b', ...SPACES_OF_B].join(' '));

    // B signs out, A signs in again: A's five are back, as A left them.
    session.pathname = '/en/network';
    session.isLoggingOut = true;
    view.rerender(<App />);
    expect(shortcuts()).toBe('');
    session.userId = null;
    session.isLoggingOut = false;
    view.rerender(<App />);
    expect(shortcuts()).toBe('');
    session.userId = A;
    view.rerender(<App />);
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
    expect(reopen()).toBe('vault-test');
  });

  it('are back after a hard reload, and not shown before it is known who is here', () => {
    visitAs(A, SPACES_OF_A);
    reload();

    // The session is still being read.
    session.isLoading = true;
    const view = render(<App />);
    expect(shortcuts()).toBe('');
    expect(reopen()).toBe('none');

    session.isLoading = false;
    session.userId = A;
    view.rerender(<App />);
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
    expect(reopen()).toBe('vault-test');
  });

  it('survive a reload that first reads as signed out', () => {
    visitAs(A, SPACES_OF_A);
    reload();

    const view = render(<App />);
    expect(shortcuts()).toBe('');

    session.userId = A;
    view.rerender(<App />);
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
  });

  it('are not shown when the page is opened signed out after A was here', () => {
    visitAs(A, SPACES_OF_A);
    reload();
    render(<App />);
    expect(shortcuts()).toBe('');
    nothingToRead();
    expect(lastVisitedSpaceSlug()).toBeNull();
  });

  it('are not shown when the page is opened by B after A was here', () => {
    visitAs(A, SPACES_OF_A);
    reload();
    session.userId = B;
    render(<App />);
    expect(shortcuts()).toBe('');
    nothingToRead();
    expect(lastVisitedSpaceSlug()).toBeNull();
  });

  it('are hidden when the session ends without a sign-out here, and back when A signs in', () => {
    session.userId = A;
    visitAs(A, SPACES_OF_A);
    const view = render(<App />);
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));

    // Signed out in another tab, or the session ran out.
    session.userId = null;
    view.rerender(<App />);
    expect(shortcuts()).toBe('');
    nothingToRead();

    session.userId = A;
    view.rerender(<App />);
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
  });

  it('are back as they were when the sign-out fails', () => {
    session.userId = A;
    visitAs(A, SPACES_OF_A);
    const view = render(<App />);
    session.isLoggingOut = true;
    view.rerender(<App />);
    expect(shortcuts()).toBe('');

    // The session did not end: A is still signed in.
    session.isLoggingOut = false;
    view.rerender(<App />);
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
  });

  it('do not pass the space A had open at sign-out on to the visitor or to B', () => {
    session.userId = A;
    session.pathname = '/en/dho/vault-test/overview';
    visitAs(A, SPACES_OF_A);
    const view = render(<App />);

    // The page stays on A's space through the sign-out.
    session.isLoggingOut = true;
    view.rerender(<App />);
    session.userId = null;
    session.isLoggingOut = false;
    view.rerender(<App />);
    expect(shortcuts()).toBe('');
    nothingToRead();

    session.pathname = '/en/network';
    session.userId = B;
    view.rerender(<App />);
    expect(shortcuts()).toBe('');
    nothingToRead();
  });

  it('record the space a reload opens on, once it is known whose it is', () => {
    visitAs(A, SPACES_OF_A);
    reload();
    session.isLoading = true;
    session.pathname = '/en/dho/space-q/overview';
    const view = render(<App />);
    expect(shortcuts()).toBe('');

    session.isLoading = false;
    session.userId = A;
    view.rerender(<App />);
    expect(readRecentSpaceSlugs()).toEqual([
      'space-q',
      'vault-test',
      'clean-space-b',
      'vlad-sandbox',
      'hypha-energy-general-assembly',
    ]);
    expect(readLastActiveSpaceSlug()).toBe('space-q');
  });

  it('bring back, for their member, the shortcuts an earlier build saved', () => {
    storeSharedHistory(A);
    session.userId = A;
    render(<App />);
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
  });
});
