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
  resolveLoginSettle,
  useLoginSettling,
} from '../login-settle';

describe('resolveLoginSettle', () => {
  it('settles a sign-in made in the modal until the modal closes', () => {
    const signedOut = { authenticated: false, settling: false };
    const signedIn = resolveLoginSettle(signedOut, {
      authenticated: true,
      isModalOpen: true,
    });
    expect(signedIn).toEqual({ authenticated: true, settling: true });

    const stillOpen = resolveLoginSettle(signedIn, {
      authenticated: true,
      isModalOpen: true,
    });
    expect(stillOpen).toBe(signedIn);

    expect(
      resolveLoginSettle(signedIn, { authenticated: true, isModalOpen: false }),
    ).toEqual({ authenticated: true, settling: false });
  });

  it('does not settle a session restored with no modal on screen', () => {
    expect(
      resolveLoginSettle(
        { authenticated: false, settling: false },
        { authenticated: true, isModalOpen: false },
      ),
    ).toEqual({ authenticated: true, settling: false });
  });

  it('does not settle when a modal opens for someone already signed in', () => {
    const signedIn = { authenticated: true, settling: false };
    expect(
      resolveLoginSettle(signedIn, { authenticated: true, isModalOpen: true }),
    ).toBe(signedIn);
  });

  it('stops settling when the person is signed out', () => {
    expect(
      resolveLoginSettle(
        { authenticated: true, settling: true },
        { authenticated: false, isModalOpen: true },
      ),
    ).toEqual({ authenticated: false, settling: false });
  });
});

describe('LoginSettleProvider', () => {
  /** Every (authenticated, settling) pair the tree was rendered with. */
  let seen: string[];

  function Probe() {
    const settling = useLoginSettling();
    seen.push(`signedIn=${privy.state.authenticated};settling=${settling}`);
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
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('never shows the tree signed in and not settling while the modal is open', () => {
    const view = render(tree());
    privy.state = { authenticated: false, isModalOpen: true };
    view.rerender(tree());
    privy.state = { authenticated: true, isModalOpen: true };
    view.rerender(tree());

    expect(seen).toContain('signedIn=true;settling=true');
    expect(seen).not.toContain('signedIn=true;settling=false');

    privy.state = { authenticated: true, isModalOpen: false };
    view.rerender(tree());
    expect(seen.at(-1)).toBe('signedIn=true;settling=false');
  });

  it('stops waiting after the limit when the modal stays open', () => {
    const view = render(tree());
    privy.state = { authenticated: true, isModalOpen: true };
    view.rerender(tree());
    expect(seen.at(-1)).toBe('signedIn=true;settling=true');

    act(() => {
      vi.advanceTimersByTime(LOGIN_SETTLE_MAX_MS - 1);
    });
    expect(seen.at(-1)).toBe('signedIn=true;settling=true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(seen.at(-1)).toBe('signedIn=true;settling=false');

    // The modal is still open: it must not start waiting again.
    view.rerender(tree());
    expect(seen.at(-1)).toBe('signedIn=true;settling=false');
  });

  it('does not wait for a session that is restored without the modal', () => {
    const view = render(tree());
    privy.state = { authenticated: true, isModalOpen: false };
    view.rerender(tree());

    expect(seen).not.toContain('signedIn=true;settling=true');
    expect(seen.at(-1)).toBe('signedIn=true;settling=false');
  });

  it('reports not settling outside the provider', () => {
    render(<Probe />);
    expect(seen).toEqual(['signedIn=false;settling=false']);
  });
});
