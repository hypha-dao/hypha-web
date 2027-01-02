// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const privy = vi.hoisted(() => ({
  state: { authenticated: false, isModalOpen: false },
}));

vi.mock('@privy-io/react-auth', () => ({
  usePrivy: () => privy.state,
}));

import {
  LOGIN_SETTLE_MAX_MS,
  LoginSettleProvider,
  POST_LOGIN_QUIET_MS,
  resolveLoginSettle,
  useLoginSettling,
  usePostLoginHold,
} from '../login-settle';
import { resetOAuthReturnForTests } from '../oauth-return';

describe('resolveLoginSettle', () => {
  it('holds a sign-in made in the modal until the modal closes, then goes quiet', () => {
    const signedOut = { authenticated: false, phase: 'idle' as const };
    const signedIn = resolveLoginSettle(signedOut, {
      authenticated: true,
      isModalOpen: true,
    });
    expect(signedIn).toEqual({ authenticated: true, phase: 'modal' });

    const stillOpen = resolveLoginSettle(signedIn, {
      authenticated: true,
      isModalOpen: true,
    });
    expect(stillOpen).toBe(signedIn);

    expect(
      resolveLoginSettle(signedIn, { authenticated: true, isModalOpen: false }),
    ).toEqual({ authenticated: true, phase: 'quiet' });
  });

  it('does not hold a session restored with no modal on screen', () => {
    expect(
      resolveLoginSettle(
        { authenticated: false, phase: 'idle' },
        { authenticated: true, isModalOpen: false },
      ),
    ).toEqual({ authenticated: true, phase: 'idle' });
  });

  it('goes quiet for a sign-in coming back from a provider with no modal', () => {
    expect(
      resolveLoginSettle(
        { authenticated: false, phase: 'idle' },
        { authenticated: true, isModalOpen: false, isOAuthReturn: true },
      ),
    ).toEqual({ authenticated: true, phase: 'quiet' });
  });

  it('does not hold when a modal opens for someone already signed in', () => {
    const signedIn = { authenticated: true, phase: 'idle' as const };
    expect(
      resolveLoginSettle(signedIn, { authenticated: true, isModalOpen: true }),
    ).toBe(signedIn);
  });

  it('does not start again when a modal opens during the quiet moment', () => {
    const quiet = { authenticated: true, phase: 'quiet' as const };
    expect(
      resolveLoginSettle(quiet, { authenticated: true, isModalOpen: true }),
    ).toBe(quiet);
  });

  it('ends at once when the person is signed out', () => {
    expect(
      resolveLoginSettle(
        { authenticated: true, phase: 'modal' },
        { authenticated: false, isModalOpen: true },
      ),
    ).toEqual({ authenticated: false, phase: 'idle' });
    expect(
      resolveLoginSettle(
        { authenticated: true, phase: 'quiet' },
        { authenticated: false, isModalOpen: false },
      ),
    ).toEqual({ authenticated: false, phase: 'idle' });
  });
});

describe('LoginSettleProvider', () => {
  /** Every render: signed in, waiting for the modal, background work held. */
  let seen: string[];

  function Probe() {
    const settling = useLoginSettling();
    const hold = usePostLoginHold();
    seen.push(
      `signedIn=${privy.state.authenticated};settling=${settling};hold=${hold}`,
    );
    return null;
  }

  const tree = () => (
    <LoginSettleProvider>
      <Probe />
    </LoginSettleProvider>
  );

  beforeEach(() => {
    seen = [];
    privy.state = { authenticated: false, isModalOpen: false };
    window.history.replaceState(null, '', '/en/network');
    resetOAuthReturnForTests();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
    resetOAuthReturnForTests();
  });

  it('never shows the tree signed in and not waiting while the modal is open', () => {
    const view = render(tree());
    privy.state = { authenticated: false, isModalOpen: true };
    view.rerender(tree());
    privy.state = { authenticated: true, isModalOpen: true };
    view.rerender(tree());

    expect(seen).toContain('signedIn=true;settling=true;hold=true');
    expect(seen.filter((entry) => entry.startsWith('signedIn=true'))).toEqual(
      expect.arrayContaining(['signedIn=true;settling=true;hold=true']),
    );
    expect(seen).not.toContain('signedIn=true;settling=false;hold=false');

    privy.state = { authenticated: true, isModalOpen: false };
    view.rerender(tree());
    // The modal has closed: signed-in work starts, background work still waits.
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=true');
  });

  it('releases background work a short moment after the modal closed', () => {
    const view = render(tree());
    privy.state = { authenticated: true, isModalOpen: true };
    view.rerender(tree());
    privy.state = { authenticated: true, isModalOpen: false };
    view.rerender(tree());

    act(() => {
      vi.advanceTimersByTime(POST_LOGIN_QUIET_MS - 1);
    });
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=false');
  });

  it('stops waiting after the limit when the modal stays open, and always ends', () => {
    const view = render(tree());
    privy.state = { authenticated: true, isModalOpen: true };
    view.rerender(tree());
    expect(seen.at(-1)).toBe('signedIn=true;settling=true;hold=true');

    act(() => {
      vi.advanceTimersByTime(LOGIN_SETTLE_MAX_MS - 1);
    });
    expect(seen.at(-1)).toBe('signedIn=true;settling=true;hold=true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=true');

    // The modal is still open: it must not start waiting again.
    view.rerender(tree());
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=true');

    act(() => {
      vi.advanceTimersByTime(POST_LOGIN_QUIET_MS);
    });
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=false');
    view.rerender(tree());
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=false');
  });

  it('does not wait at all for a session that is restored without the modal', () => {
    const view = render(tree());
    privy.state = { authenticated: true, isModalOpen: false };
    view.rerender(tree());

    expect(seen.filter((entry) => entry.includes('hold=true'))).toEqual([]);
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=false');
  });

  it('holds background work, not the token, for a sign-in coming back from a provider', () => {
    window.history.replaceState(
      null,
      '',
      '/en/network?privy_oauth_state=abc&privy_oauth_code=def',
    );
    const view = render(tree());
    // Privy removes the code from the address before it reports the sign-in.
    window.history.replaceState(null, '', '/en/network');
    privy.state = { authenticated: true, isModalOpen: false };
    view.rerender(tree());
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=true');

    act(() => {
      vi.advanceTimersByTime(POST_LOGIN_QUIET_MS);
    });
    expect(seen.at(-1)).toBe('signedIn=true;settling=false;hold=false');
  });

  it('stops holding when the person signs out', () => {
    const view = render(tree());
    privy.state = { authenticated: true, isModalOpen: true };
    view.rerender(tree());
    privy.state = { authenticated: false, isModalOpen: false };
    view.rerender(tree());
    expect(seen.at(-1)).toBe('signedIn=false;settling=false;hold=false');
  });

  it('reports no wait outside the provider', () => {
    render(<Probe />);
    expect(seen).toEqual(['signedIn=false;settling=false;hold=false']);
  });
});
