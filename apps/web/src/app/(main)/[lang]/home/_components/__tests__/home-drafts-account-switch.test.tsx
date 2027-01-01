// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FIXED_NOW,
  MockLink,
  homeProposalDraft,
  homeQuestDraft,
  homeSpace,
  translate,
} from './home-test-utils';

/**
 * My drafts through a direct switch of account, with Home left open: the
 * widget, the hook that reads the drafts and the hook that holds the token
 * are the real ones. Only the session and the server are stood in for.
 */

const A = 'did:privy:switch-account-a';
const B = 'did:privy:switch-account-b';
const TOKEN: Record<string, string> = {
  [A]: 'token-of-switch-a',
  [B]: 'token-of-switch-b',
};

const auth = vi.hoisted(() => ({
  userId: null as string | null,
  /** A sign-out has started; the session has not ended yet. */
  loggingOut: false,
  getAccessToken: (): Promise<string | null> => Promise.resolve(null),
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    getAccessToken: () => auth.getAccessToken(),
    user: auth.userId ? { id: auth.userId } : null,
    isAuthenticated: Boolean(auth.userId),
    isLoading: false,
    isLoggingOut: auth.loggingOut,
  }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useFormatter: () => ({ relativeTime: () => '2h ago' }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock('@hypha-platform/core/client', async () => ({
  ...(await import(
    '../../../../../../../../../packages/core/src/proposal-drafts/registry'
  )),
}));

import { HomeDraftsWidget } from '../home-drafts';

const OF_A = ['Private proposal draft of A', 'Private quest draft of A'];
const ofA = [
  homeProposalDraft({ title: OF_A[0] }),
  homeQuestDraft({ title: OF_A[1] }),
];
const ofB = [homeQuestDraft({ key: 'quest:77', id: 77, title: 'Draft of B' })];

function Home() {
  return (
    <SWRConfig
      value={{
        provider: () => new Map(),
        dedupingInterval: 0,
        errorRetryCount: 0,
      }}
    >
      <HomeDraftsWidget
        lang="en"
        slot="main"
        spaces={[homeSpace()]}
        chosenSpaces={new Set()}
        onClearSpaces={() => undefined}
      />
    </SWRConfig>
  );
}

const titles = () =>
  screen.queryAllByTestId('home-row-title').map((title) => title.textContent);

/** True once a draft of A has been on the page, at any moment from now on. */
function watchForDraftsOfA() {
  const state = { shown: false };
  const look = () => {
    const text = document.body.textContent ?? '';
    if (OF_A.some((title) => text.includes(title))) state.shown = true;
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  return {
    get shown() {
      look();
      return state.shown;
    },
    stop: () => observer.disconnect(),
  };
}

describe('My drafts when the account changes while Home stays open', () => {
  let bAnswer: () => Response | Promise<Response>;
  let asked: string[];

  beforeEach(() => {
    auth.userId = A;
    auth.loggingOut = false;
    auth.getAccessToken = () =>
      Promise.resolve(TOKEN[auth.userId ?? ''] ?? null);
    asked = [];
    bAnswer = () => Response.json({ drafts: ofB });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: unknown, init?: RequestInit) => {
        const token =
          (init?.headers as Record<string, string> | undefined)
            ?.Authorization ?? '';
        asked.push(token);
        // As the server does: whose drafts they are is the token's to say.
        if (token === `Bearer ${TOKEN[A]}`) {
          return Response.json({ drafts: ofA });
        }
        if (token === `Bearer ${TOKEN[B]}`) return bAnswer();
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function openAsA() {
    const view = render(<Home />);
    await waitFor(() => expect(titles()).toEqual(OF_A));
    return view;
  }

  it("never shows A's drafts to B while B's are loading", async () => {
    let release: (() => void) | null = null;
    bAnswer = async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return Response.json({ drafts: ofB });
    };
    const view = await openAsA();

    const watch = watchForDraftsOfA();
    auth.userId = B;
    view.rerender(<Home />);
    // From the first render as B: the loading rows, not the list of before.
    expect(titles()).toEqual([]);
    expect(screen.getByTestId('home-drafts-loading')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'widgetDrafts',
    );

    await waitFor(() => expect(release).not.toBeNull());
    expect(titles()).toEqual([]);
    expect(screen.getByTestId('home-drafts-loading')).toBeTruthy();
    expect(watch.shown).toBe(false);

    await act(async () => {
      release?.();
    });
    await waitFor(() => expect(titles()).toEqual(['Draft of B']));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'myDraftsTitle:{"count":1}',
    );
    expect(watch.shown).toBe(false);
    watch.stop();
    // B was never asked for with A's token.
    const afterA = asked.slice(asked.lastIndexOf(`Bearer ${TOKEN[A]}`) + 1);
    expect(afterA.length).toBeGreaterThan(0);
    expect(afterA.every((token) => token === `Bearer ${TOKEN[B]}`)).toBe(true);
  });

  it("never shows A's drafts to B when B's request fails", async () => {
    bAnswer = () =>
      Response.json({ error: 'Failed to load drafts' }, { status: 500 });
    const view = await openAsA();

    const watch = watchForDraftsOfA();
    auth.userId = B;
    view.rerender(<Home />);
    expect(titles()).toEqual([]);

    // The failure is said, with its retry; no list stays in its place.
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'couldNotLoad:{"section":"sectionDrafts"}',
      ),
    );
    expect(titles()).toEqual([]);
    expect(screen.queryByTestId('home-drafts-empty')).toBeNull();
    expect(watch.shown).toBe(false);

    // And it stays so: B's read keeps failing, A's list does not come back.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(titles()).toEqual([]);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(watch.shown).toBe(false);
    watch.stop();
  });

  it("never shows A's drafts to B while B's token is still being fetched", async () => {
    const view = await openAsA();
    const requests = asked.length;

    let giveToken: (token: string) => void = () => undefined;
    auth.getAccessToken = () =>
      new Promise<string>((resolve) => {
        giveToken = resolve;
      });
    const watch = watchForDraftsOfA();
    auth.userId = B;
    view.rerender(<Home />);
    expect(titles()).toEqual([]);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(titles()).toEqual([]);
    expect(screen.getByTestId('home-drafts-loading')).toBeTruthy();
    // Nothing was asked in the meantime: there is no token to ask with.
    expect(asked).toHaveLength(requests);
    expect(watch.shown).toBe(false);

    await act(async () => {
      giveToken(TOKEN[B]!);
    });
    await waitFor(() => expect(titles()).toEqual(['Draft of B']));
    expect(watch.shown).toBe(false);
    watch.stop();
  });

  it("shows none of A's drafts from the moment A's sign-out starts", async () => {
    const view = await openAsA();
    const requests = asked.length;

    // Logout in the profile menu. The session is still there for a moment:
    // A is still authenticated and A's token still works.
    auth.loggingOut = true;
    view.rerender(<Home />);
    // Gone in that very render, not when the session has ended.
    expect(titles()).toEqual([]);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'widgetDrafts',
    );
    const watch = watchForDraftsOfA();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(titles()).toEqual([]);
    // Nothing more is read for the member who is leaving.
    expect(asked).toHaveLength(requests);

    // The session has ended.
    auth.userId = null;
    auth.loggingOut = false;
    view.rerender(<Home />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(titles()).toEqual([]);
    expect(watch.shown).toBe(false);
    watch.stop();
  });
});
