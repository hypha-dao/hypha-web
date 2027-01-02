// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  auth: { isAuthenticated: false, isPostLoginHold: false },
  pathname: '/en/network',
  noSessionTrace: true,
  oauthHoldMs: 0,
  settled: false,
}));

vi.mock('next/dynamic', () => ({
  default: () => () => <div data-testid="matrix-engine" />,
}));
vi.mock('next/navigation', () => ({
  usePathname: () => env.pathname,
}));
vi.mock('@hypha-platform/authentication', async () => {
  const { createContext } = await import('react');
  return {
    NoSessionCookieContext: createContext(false),
    browserHasNoSessionTrace: () => env.noSessionTrace,
    oauthReturnHoldMs: () => env.oauthHoldMs,
    useAuthentication: () => env.auth,
  };
});
vi.mock('@hypha-platform/epics/screen-prefetch', () => ({
  useDocumentSettled: () => env.settled,
}));

import { NoSessionCookieContext } from '@hypha-platform/authentication';
import {
  requestMatrixEngine,
  resetMatrixEngineDemandForTests,
} from '@hypha-platform/core/matrix-context';
import {
  ConditionalMatrixProvider,
  isMessagesPath,
} from '../conditional-matrix-provider';

/** A page that arrived with no session cookie (a visitor, then a sign-in). */
const tree = (noSessionCookie = true) => (
  <NoSessionCookieContext.Provider value={noSessionCookie}>
    <ConditionalMatrixProvider enabled>
      <div data-testid="page" />
    </ConditionalMatrixProvider>
  </NoSessionCookieContext.Provider>
);

const engine = () => screen.queryByTestId('matrix-engine');

beforeEach(() => {
  env.auth = { isAuthenticated: false, isPostLoginHold: false };
  env.pathname = '/en/network';
  env.noSessionTrace = true;
  env.oauthHoldMs = 0;
  env.settled = false;
  resetMatrixEngineDemandForTests();
});
afterEach(cleanup);

describe('isMessagesPath', () => {
  it('knows the Messages screen in any language', () => {
    expect(isMessagesPath('/en/messages')).toBe(true);
    expect(isMessagesPath('/pt/messages/direct/abc')).toBe(true);
    expect(isMessagesPath('/en/dho/messages-team')).toBe(false);
    expect(isMessagesPath('/en/dho/garden/messages')).toBe(false);
    expect(isMessagesPath(null)).toBe(false);
  });
});

describe('ConditionalMatrixProvider', () => {
  it('starts with the page for a session that was restored', () => {
    env.auth = { isAuthenticated: true, isPostLoginHold: false };
    render(tree(false));
    expect(engine()).not.toBeNull();
  });

  it('starts at once for a signed-in person when no sign-in is finishing', () => {
    env.auth = { isAuthenticated: true, isPostLoginHold: false };
    render(tree());
    expect(engine()).not.toBeNull();
  });

  it('waits while a sign-in is finishing, and starts when it has', () => {
    const view = render(tree());
    expect(engine()).toBeNull();

    env.auth = { isAuthenticated: true, isPostLoginHold: true };
    view.rerender(tree());
    expect(engine()).toBeNull();
    expect(screen.getByTestId('page')).toBeTruthy();

    env.auth = { isAuthenticated: true, isPostLoginHold: false };
    view.rerender(tree());
    expect(engine()).not.toBeNull();
  });

  it('does not wait on the Messages screen', () => {
    env.pathname = '/en/messages';
    env.auth = { isAuthenticated: true, isPostLoginHold: true };
    render(tree());
    expect(engine()).not.toBeNull();
  });

  it('stops waiting when the person opens Messages during the wait', () => {
    env.auth = { isAuthenticated: true, isPostLoginHold: true };
    const view = render(tree());
    expect(engine()).toBeNull();

    env.pathname = '/en/messages';
    view.rerender(tree());
    expect(engine()).not.toBeNull();
  });

  it('stops waiting when a discussion on screen asks for chat', () => {
    env.auth = { isAuthenticated: true, isPostLoginHold: true };
    render(tree());
    expect(engine()).toBeNull();

    act(() => requestMatrixEngine());
    expect(engine()).not.toBeNull();
  });

  it('keeps running once started, whatever comes after', () => {
    env.auth = { isAuthenticated: true, isPostLoginHold: false };
    const view = render(tree());
    expect(engine()).not.toBeNull();

    env.auth = { isAuthenticated: true, isPostLoginHold: true };
    view.rerender(tree());
    expect(engine()).not.toBeNull();
    env.auth = { isAuthenticated: false, isPostLoginHold: false };
    view.rerender(tree());
    expect(engine()).not.toBeNull();
  });

  it('still waits for the document to settle for a visitor known to be signed out', () => {
    const view = render(tree());
    expect(engine()).toBeNull();
    env.settled = true;
    view.rerender(tree());
    expect(engine()).not.toBeNull();
  });

  it('never starts where chat is off', () => {
    env.auth = { isAuthenticated: true, isPostLoginHold: false };
    render(
      <ConditionalMatrixProvider enabled={false}>
        <div />
      </ConditionalMatrixProvider>,
    );
    expect(engine()).toBeNull();
  });
});
