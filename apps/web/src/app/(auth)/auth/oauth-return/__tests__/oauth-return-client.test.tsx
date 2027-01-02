// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  isAuthenticated: false,
  isLoading: true,
  isModalOpen: false,
  getAccessToken: vi.fn(async () => 'token' as string | null),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => auth,
}));
const warmup = vi.hoisted(() => {
  const stop = vi.fn();
  const start = vi.fn((path: string) => {
    void path;
    return stop;
  });
  return { stop, start };
});
vi.mock('@web/lib/oauth-return-warmup', () => ({
  warmReturnDestination: warmup.start,
}));

import { OAuthReturnClient } from '../oauth-return-client';
import {
  OAUTH_RETURN_NOT_READY_MAX_MS,
  OAUTH_RETURN_SIGNED_OUT_GRACE_MS,
  OAUTH_RETURN_SKIP_COOKIE,
} from '@web/lib/oauth-return-route';

const OAUTH =
  'privy_oauth_state=state-sentinel&privy_oauth_provider=google&privy_oauth_code=code-sentinel';
const TO = encodeURIComponent('/en/dho/garden/agreements?invite=abc');

const replace = vi.fn();
let opener: unknown = null;

function open(search: string, hash = '') {
  window.history.replaceState({}, '', `/auth/oauth-return${search}${hash}`);
}

/** What Privy does when it is done with the code. */
function privyClearsAddress() {
  const url = new URL(window.location.href);
  for (const name of [
    'privy_oauth_code',
    'privy_oauth_state',
    'privy_oauth_provider',
  ]) {
    url.searchParams.delete(name);
  }
  window.history.replaceState({}, '', url);
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const page = () => <OAuthReturnClient />;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  auth.isAuthenticated = false;
  auth.isLoading = true;
  auth.isModalOpen = false;
  auth.getAccessToken.mockClear();
  auth.getAccessToken.mockImplementation(async () => 'token');
  replace.mockClear();
  warmup.start.mockClear();
  warmup.stop.mockClear();
  opener = null;
  document.cookie = `${OAUTH_RETURN_SKIP_COOKIE}=; Max-Age=0; Path=/`;
  vi.stubGlobal('location', {
    get search() {
      return new URL(window.document.URL).search;
    },
    get hash() {
      return new URL(window.document.URL).hash;
    },
    get href() {
      return window.document.URL;
    },
    replace,
  });
  Object.defineProperty(window, 'opener', {
    configurable: true,
    get: () => opener,
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the sign-in return page', () => {
  it('goes back to where the sign-in started once Privy has signed the person in', async () => {
    open(`?${OAUTH}&to=${TO}`);
    const view = render(page());
    await advance(1_000);
    expect(replace).not.toHaveBeenCalled();

    // Privy is ready and shows its progress window while it exchanges the code.
    auth.isLoading = false;
    auth.isModalOpen = true;
    view.rerender(page());
    await advance(1_000);
    expect(replace).not.toHaveBeenCalled();

    // Signed in: the success screen is still up.
    auth.isAuthenticated = true;
    privyClearsAddress();
    view.rerender(page());
    await advance(1_000);
    expect(replace).not.toHaveBeenCalled();

    // Privy closed its window.
    auth.isModalOpen = false;
    view.rerender(page());
    await advance(400);
    expect(auth.getAccessToken).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(
      '/en/dho/garden/agreements?invite=abc',
    );
  });

  it('goes back once, however long the page stays', async () => {
    open(`?${OAUTH}&to=${TO}`);
    auth.isLoading = false;
    auth.isAuthenticated = true;
    render(page());
    await advance(5_000);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('still goes back when the token cannot be read', async () => {
    open(`?${OAUTH}&to=${TO}`);
    auth.isLoading = false;
    auth.isAuthenticated = true;
    auth.getAccessToken.mockImplementation(async () => {
      throw new Error('no token');
    });
    render(page());
    await advance(400);
    expect(replace).toHaveBeenCalledWith(
      '/en/dho/garden/agreements?invite=abc',
    );
  });

  it('keeps the fragment of the starting address', async () => {
    open(`?${OAUTH}&to=${encodeURIComponent('/en/home')}`, '#section');
    auth.isLoading = false;
    auth.isAuthenticated = true;
    render(page());
    await advance(400);
    expect(replace).toHaveBeenCalledWith('/en/home#section');
  });

  it('goes back signed out after a failed sign-in, once Privy’s window is closed', async () => {
    open(`?${OAUTH}&to=${TO}`);
    auth.isLoading = false;
    auth.isModalOpen = true;
    const view = render(page());
    privyClearsAddress();
    await advance(10_000);
    // The error stays on screen for as long as Privy shows it.
    expect(replace).not.toHaveBeenCalled();

    auth.isModalOpen = false;
    view.rerender(page());
    await advance(400);
    expect(auth.getAccessToken).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith(
      '/en/dho/garden/agreements?invite=abc',
    );
  });

  it('waits a moment before believing a sign-in ended signed out', async () => {
    open(`?${OAUTH}&to=${TO}`);
    auth.isLoading = false;
    render(page());
    await advance(400);
    privyClearsAddress();
    await advance(OAUTH_RETURN_SIGNED_OUT_GRACE_MS - 400);
    expect(replace).not.toHaveBeenCalled();
    await advance(800);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('hands the return back to the app when Privy never starts', async () => {
    open(`?${OAUTH}&to=${TO}`);
    render(page());
    await advance(OAUTH_RETURN_NOT_READY_MAX_MS - 400);
    expect(replace).not.toHaveBeenCalled();
    await advance(800);

    expect(replace).toHaveBeenCalledTimes(1);
    const target = new URL(
      replace.mock.calls[0]?.[0] as string,
      'https://app.example.org',
    );
    expect(target.pathname).toBe('/en/dho/garden/agreements');
    expect(target.searchParams.get('invite')).toBe('abc');
    expect(target.searchParams.get('privy_oauth_code')).toBe('code-sentinel');
    expect(target.searchParams.get('privy_oauth_state')).toBe('state-sentinel');
    expect(target.searchParams.get('privy_oauth_provider')).toBe('google');
    // So the middleware lets the app answer this time.
    expect(document.cookie).toContain(`${OAUTH_RETURN_SKIP_COOKIE}=1`);
  });

  it('never leaves for another site', async () => {
    open(`?${OAUTH}&to=${encodeURIComponent('//evil.example.org/en/home')}`);
    auth.isLoading = false;
    auth.isAuthenticated = true;
    render(page());
    await advance(400);
    expect(replace).toHaveBeenCalledWith('/');
  });

  it('opened with nothing to complete: goes to the root', async () => {
    open('');
    auth.isLoading = false;
    render(page());
    await advance(OAUTH_RETURN_SIGNED_OUT_GRACE_MS + 400);
    expect(replace).toHaveBeenCalledWith('/');
  });

  it('as a popup: leaves it to Privy, which reports to the opener and closes', async () => {
    opener = { location: { origin: 'https://app.example.org' } };
    open(`?${OAUTH}&to=${TO}`);
    auth.isLoading = false;
    auth.isAuthenticated = true;
    render(page());
    await advance(30_000);
    expect(replace).not.toHaveBeenCalled();
  });

  it('starts fetching what the page it goes back to is made of, at once and only once', async () => {
    open(`?${OAUTH}&to=${TO}`);
    const view = render(page());
    // Before Privy is ready, and before anything else happens.
    expect(warmup.start).toHaveBeenCalledTimes(1);
    expect(warmup.start).toHaveBeenCalledWith(
      '/en/dho/garden/agreements?invite=abc',
    );

    auth.isLoading = false;
    auth.isAuthenticated = true;
    view.rerender(page());
    await advance(400);
    expect(replace).toHaveBeenCalledWith(
      '/en/dho/garden/agreements?invite=abc',
    );
    expect(warmup.start).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(warmup.stop).toHaveBeenCalled();
  });

  it('never fetches for another site, and not in a popup', async () => {
    open(`?${OAUTH}&to=${encodeURIComponent('//evil.example/x')}`);
    const first = render(page());
    expect(warmup.start).toHaveBeenCalledTimes(1);
    expect(warmup.start).toHaveBeenCalledWith('/');
    first.unmount();
    warmup.start.mockClear();

    opener = { location: { origin: 'https://app.hypha.test' } };
    open(`?${OAUTH}&to=${TO}`);
    render(page());
    await advance(1_000);
    expect(warmup.start).not.toHaveBeenCalled();
  });

  it('shows a busy indicator and no text', () => {
    open(`?${OAUTH}&to=${TO}`);
    const { container } = render(page());
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    expect(container.textContent).toBe('');
  });
});
