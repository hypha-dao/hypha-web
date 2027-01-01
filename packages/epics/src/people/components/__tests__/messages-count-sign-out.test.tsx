// @vitest-environment jsdom
import * as React from 'react';
import type { MatrixClient } from 'matrix-js-sdk';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The unread badge on Messages (top bar, profile menu, phone tab bar) is read
 * from the chat session, and that session lives until the sign-in session has
 * ended: a second or two after the member asked to sign out. In the QA round
 * the badge of the member who had signed out stayed on screen for that long.
 */

const world = vi.hoisted(() => ({
  client: null as unknown,
  jwt: 'token-of-a' as string | undefined,
  /** Unread messages in the channels of the chat session. */
  unread: 6,
}));

vi.mock('@hypha-platform/core/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@hypha-platform/core/client')>()),
  useMatrix: () => ({ client: world.client }),
  useJwt: () => ({ jwt: world.jwt }),
}));
vi.mock('@hypha-platform/core/matrix/server/actions', () => ({
  listBoundChatRoomIdsAmongAction: async () => [],
}));
// The inbox lookup that names the rooms: not answered, which the count allows.
vi.mock('swr', () => ({ default: () => ({ data: undefined }) }));
// Counting itself is tested with the inbox; here the session has `unread`.
vi.mock('../messages-inbox', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../messages-inbox')>()),
  channelRowsFromSnapshots: () => [{ unread: world.unread }],
}));

import {
  markSignOutEnded,
  markSignOutStarted,
} from '@hypha-platform/authentication';

import { MessagesCountBridge } from '../messages-count-bridge';
import { useMessagesScreenCount } from '../my-connections';

/** A chat session that is up and has no rooms of its own to summarise. */
function chatSession(): MatrixClient {
  return {
    getUserId: () => '@prod_privy_did_privy_a:example.org',
    getRooms: () => [],
    getRoom: () => null,
    getAccountData: () => undefined,
    on: () => undefined,
    removeListener: () => undefined,
  } as unknown as MatrixClient;
}

/** What the hook returns, on every render. */
const shown: number[] = [];
function Badge() {
  const count = useMessagesScreenCount();
  shown.push(count);
  return <output data-testid="badge">{count}</output>;
}

/** The top bar: it keeps the last count its reader reported. */
function TopBar({ signedIn }: { signedIn: boolean }) {
  const [count, setCount] = React.useState(0);
  return (
    <>
      <output data-testid="badge">{count}</output>
      {signedIn ? <MessagesCountBridge onCount={setCount} /> : null}
    </>
  );
}

const badge = () => screen.getByTestId('badge').textContent;

describe('the Messages unread count when the member signs out', () => {
  beforeEach(() => {
    world.client = chatSession();
    world.jwt = 'token-of-a';
    world.unread = 6;
    shown.length = 0;
  });
  afterEach(() => {
    cleanup();
    act(() => markSignOutEnded());
  });

  it('is the count of the chat session while the member is signed in', () => {
    render(<Badge />);
    expect(badge()).toBe('6');
  });

  it('is zero from the moment the sign-out starts, with the chat session still up', () => {
    render(<Badge />);
    expect(badge()).toBe('6');

    shown.length = 0;
    act(() => markSignOutStarted());
    // The session has not ended: same chat session, same token.
    expect(world.client).not.toBeNull();
    expect(badge()).toBe('0');
    // Not one render with the old count after the click.
    expect(shown.length).toBeGreaterThan(0);
    expect(new Set(shown)).toEqual(new Set([0]));
  });

  it('stays zero when the session ends before the chat session is taken down', () => {
    const { rerender } = render(<Badge />);
    act(() => markSignOutStarted());

    // The session has ended: the token goes first, the chat session after it.
    shown.length = 0;
    world.jwt = undefined;
    act(() => markSignOutEnded());
    rerender(<Badge />);
    expect(world.client).not.toBeNull();
    expect(new Set(shown)).toEqual(new Set([0]));

    world.client = null;
    rerender(<Badge />);
    expect(new Set(shown)).toEqual(new Set([0]));
    expect(badge()).toBe('0');
  });

  it('comes back when the sign-out did not happen', () => {
    render(<Badge />);
    act(() => markSignOutStarted());
    expect(badge()).toBe('0');

    act(() => markSignOutEnded());
    expect(badge()).toBe('6');
  });

  it('clears the badge the top bar keeps, at the start of the sign-out', () => {
    render(<TopBar signedIn />);
    expect(badge()).toBe('6');

    act(() => markSignOutStarted());
    expect(badge()).toBe('0');
  });

  it('leaves no count behind when the reader is taken off the page', () => {
    // A session that ends with no sign-out click (it expired): the signed-out
    // top bar has no reader, and the next member must not start from this 6.
    const { rerender } = render(<TopBar signedIn />);
    expect(badge()).toBe('6');

    rerender(<TopBar signedIn={false} />);
    expect(badge()).toBe('0');
  });
});
