// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { SWRConfig, unstable_serialize, type Cache } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  auth: {
    isLoading: false,
    isAuthenticated: true,
    isPostLoginHold: false,
    getAccessToken: async (): Promise<string | null> => 'token-sentinel',
  },
  pathname: '/en/network',
  lastSpace: null as string | null,
  oauthHoldMs: 0,
  prefetchAllowed: true,
  prefetch: (() => undefined) as (href: string) => void,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => env.pathname,
  useRouter: () => ({ prefetch: (href: string) => env.prefetch(href) }),
}));
vi.mock('@hypha-platform/authentication', () => ({
  oauthReturnHoldMs: () => env.oauthHoldMs,
  useAuthentication: () => env.auth,
}));
vi.mock('@hypha-platform/epics/app-nav', () => ({
  lastVisitedSpaceSlug: () => env.lastSpace,
}));
vi.mock('@hypha-platform/epics/screen-prefetch', () => ({
  useScreenPrefetchAllowed: () => env.prefetchAllowed,
}));

import { forgetSharedGets, sharedGet } from '@hypha-platform/core/shared-get';
import { spaceEnergyKey } from '@hypha-platform/core/swr-keys';
import { PrefetchMainTabs } from '../prefetch-main-tabs';

const ENERGY = '/api/v1/spaces/garden/energy';

let prefetched: string[];
const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();
let cache: Cache;

const tree = () => (
  <SWRConfig value={{ provider: () => cache as never }}>
    <PrefetchMainTabs locale="en" />
  </SWRConfig>
);

/** Past the idle wait that precedes any prefetch, and the work it starts. */
const goIdle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1_500);
  });

beforeEach(() => {
  vi.useFakeTimers();
  env.auth = {
    isLoading: false,
    isAuthenticated: true,
    isPostLoginHold: false,
    getAccessToken: async () => 'token-sentinel',
  };
  env.pathname = '/en/network';
  env.lastSpace = null;
  env.oauthHoldMs = 0;
  env.prefetchAllowed = true;
  prefetched = [];
  env.prefetch = (href) => {
    prefetched.push(href);
  };
  cache = new Map() as unknown as Cache;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () =>
    Response.json({ community: 'garden' }),
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  forgetSharedGets(() => true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('PrefetchMainTabs: screens loaded ahead', () => {
  it('loads the main screens for a restored session once the page is idle', async () => {
    render(tree());
    expect(prefetched).toEqual([]);
    await goIdle();
    expect(prefetched).toEqual([
      '/en/home',
      '/en/messages',
      '/en/my-spaces',
      '/en/my-wallet',
      '/en/network',
    ]);
  });

  it('loads nothing while a sign-in is finishing, and everything when it has', async () => {
    env.auth = { ...env.auth, isPostLoginHold: true };
    const view = render(tree());
    await goIdle();
    expect(prefetched).toEqual([]);

    env.auth = { ...env.auth, isPostLoginHold: false };
    view.rerender(tree());
    await goIdle();
    expect(prefetched).toHaveLength(5);
  });

  it('stops again when a sign-in starts finishing after the page was idle', async () => {
    env.auth = { ...env.auth, isAuthenticated: false };
    env.prefetchAllowed = false;
    const view = render(tree());
    await goIdle();
    expect(prefetched).toEqual([]);

    // Signed in through the modal: held, although the person is signed in.
    env.auth = { ...env.auth, isAuthenticated: true, isPostLoginHold: true };
    env.prefetchAllowed = true;
    view.rerender(tree());
    await goIdle();
    expect(prefetched).toEqual([]);
  });

  it('still waits for a sign-in coming back from a provider', async () => {
    env.auth = { ...env.auth, isAuthenticated: false };
    env.oauthHoldMs = 20_000;
    render(tree());
    await goIdle();
    expect(prefetched).toEqual([]);
  });

  it('loads nothing on a connection that should not carry it', async () => {
    env.prefetchAllowed = false;
    render(tree());
    await goIdle();
    expect(prefetched).toEqual([]);
  });
});

describe('PrefetchMainTabs: energy data of the last space', () => {
  beforeEach(() => {
    env.lastSpace = 'garden';
  });

  it('warms it once from another screen, into the entry the energy screen reads', async () => {
    const view = render(tree());
    await goIdle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(ENERGY);
    expect(
      (fetchMock.mock.calls[0]![1] as { headers: Record<string, string> })
        .headers.Authorization,
    ).toBe('Bearer token-sentinel');
    expect(cache.get(unstable_serialize([ENERGY]))?.data).toEqual({
      community: 'garden',
    });

    view.rerender(tree());
    await goIdle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('writes the entry under the key the energy screen reads', async () => {
    render(tree());
    await goIdle();
    expect(spaceEnergyKey('garden')).toEqual([ENERGY]);
    expect(
      cache.get(unstable_serialize(spaceEnergyKey('garden')))?.data,
    ).toEqual({ community: 'garden' });
    // One entry: nothing under the bare URL or under the token.
    expect(cache.get(unstable_serialize(ENERGY))).toBeUndefined();
    expect(
      cache.get(unstable_serialize([ENERGY, 'token-sentinel'])),
    ).toBeUndefined();
  });

  it('shares its request with the energy screen opening while it is on its way', async () => {
    const release: Array<(response: Response) => void> = [];
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          release.push(resolve);
        }),
    );
    render(tree());
    await goIdle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // What `useSpaceEnergy` sends: the same URL, the same token.
    const screen = sharedGet(ENERGY, {
      'Content-Type': 'application/json',
      Authorization: 'Bearer token-sentinel',
    });
    // Someone without that token is never given the same answer.
    const visitor = sharedGet(ENERGY, { 'Content-Type': 'application/json' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      release[0]!(Response.json({ community: 'garden' }));
      release[1]!(Response.json({ error: 'refused' }, { status: 401 }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(await screen).toEqual({
      kind: 'ok',
      status: 200,
      data: { community: 'garden' },
      joined: true,
    });
    const refused = await visitor;
    expect(refused).toMatchObject({ kind: 'http-error', status: 401 });
    expect(refused).not.toHaveProperty('data');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.get(unstable_serialize([ENERGY]))?.data).toEqual({
      community: 'garden',
    });
  });

  it('a failed warm-up writes nothing', async () => {
    fetchMock.mockImplementation(
      async () => new Response('busy', { status: 503 }),
    );
    render(tree());
    await goIdle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const entry = cache.get(unstable_serialize([ENERGY]));
    expect(entry?.data).toBeUndefined();
    expect(entry?.error).toBeUndefined();
  });

  it('leaves it to the space when that space is the one on screen', async () => {
    env.pathname = '/en/dho/garden/agreements/proposal/ratify-compass';
    render(tree());
    await goIdle();
    expect(fetchMock).not.toHaveBeenCalled();
    // The screens of the space are still loaded ahead.
    expect(prefetched).toContain('/en/dho/garden/energy');
  });

  it('does not take another space with a longer name for the one on screen', async () => {
    env.pathname = '/en/dho/garden-club';
    render(tree());
    await goIdle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not ask again for data the page already has', async () => {
    cache.set(unstable_serialize([ENERGY]), { data: { community: 'cached' } });
    render(tree());
    await goIdle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waits while a sign-in is finishing', async () => {
    env.auth = { ...env.auth, isPostLoginHold: true };
    const view = render(tree());
    await goIdle();
    expect(fetchMock).not.toHaveBeenCalled();

    env.auth = { ...env.auth, isPostLoginHold: false };
    view.rerender(tree());
    await goIdle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('is skipped on a connection that should not carry background work', async () => {
    env.prefetchAllowed = false;
    render(tree());
    await goIdle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not asked for when no space is remembered', async () => {
    env.lastSpace = null;
    render(tree());
    await goIdle();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
