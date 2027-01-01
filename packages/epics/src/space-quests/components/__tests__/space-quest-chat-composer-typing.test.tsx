// @vitest-environment jsdom

import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The quest chat composer (quest helper, refine with AI Agents) lives in the
 * right panel, while its text is owned by the quest page. Typing must stay in
 * the composer: the page, the panel and the timeline do not render per key.
 */

const counts = vi.hoisted(() => ({ timelineRenders: 0 }));

vi.mock('next-intl', () => {
  const t = (key: string) => key;
  return { useTranslations: () => t, useLocale: () => 'en' };
});

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ user: null, isAuthenticated: true }),
}));

vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  const me = { person: { id: 99, name: 'Me', surname: 'User' } };
  const space = { space: undefined };
  return {
    ...actual,
    useMe: () => me,
    useSpaceBySlug: () => space,
    useJwt: () => ({ jwt: 'token', isLoadingJwt: false }),
    usePersonBySub: () => ({ person: null, isLoading: false }),
    useUserPrivyIdByMatrixId: () => ({
      privyUserId: undefined,
      isLoading: false,
    }),
  };
});

vi.mock('../../hooks/use-space-quests', () => {
  const members: never[] = [];
  return { useQuestSpaceMembers: () => members };
});

vi.mock('../../../common/human-chat-panel', async () => {
  const { HumanChatPanelChatBar } = await import(
    '../../../common/human-chat-panel/human-chat-panel-chat-bar'
  );
  const Passthrough = ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  );
  return {
    HumanChatPanelChatBar,
    HumanChatPanelErrorBoundary: Passthrough,
    HumanChatPanelHeader: () => null,
    HumanChatPanelTabs: () => null,
    HumanChatPanelMessages: () => {
      counts.timelineRenders += 1;
      return <div data-testid="timeline" />;
    },
  };
});

vi.mock(
  '../../../common/human-chat-panel/human-chat-panel-typing-indicator',
  () => ({ HumanChatPanelTypingIndicator: () => null }),
);

import type { SpaceQuestDraftPanelSession } from '../../../common/human-chat-panel-context';
import { useComposerDraft } from '../../../common/human-chat-panel/use-composer-draft';
import { SpaceQuestChatBody } from '../space-quest-chat-panel';

const TYPED = 'typed-sentinel 987654321';
const NO_MESSAGES: SpaceQuestDraftPanelSession['messages'] = [];
const host = { renders: 0, sent: [] as string[] };

/** Owns the text the way the quest pages do. */
function QuestPage({ tab = 'chat' }: { tab?: 'chat' | 'members' }) {
  host.renders += 1;
  const draft = useComposerDraft();
  const { read, replace } = draft;
  const onSend = React.useCallback(() => {
    host.sent.push(read());
    replace('');
  }, [read, replace]);
  const session = React.useMemo(
    (): SpaceQuestDraftPanelSession => ({
      spaceSlug: 'sandbox',
      questTitle: 'Quest test',
      messages: NO_MESSAGES,
      input: draft.value,
      onInputChange: draft.replace,
      onComposerInput: draft.onType,
      inputResetId: draft.resetId,
      readInput: draft.read,
      onSend,
    }),
    [
      draft.onType,
      draft.read,
      draft.replace,
      draft.resetId,
      draft.value,
      onSend,
    ],
  );
  return <SpaceQuestChatBody session={session} activeTab={tab} />;
}

function composer(): HTMLTextAreaElement {
  return screen.getByPlaceholderText('placeholder') as HTMLTextAreaElement;
}

async function type(text: string) {
  for (let end = 1; end <= text.length; end += 1) {
    await act(async () => {
      fireEvent.change(composer(), { target: { value: text.slice(0, end) } });
    });
  }
}

describe('SpaceQuestChatBody composer typing', () => {
  beforeEach(() => {
    class NoopObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', NoopObserver);
    vi.stubGlobal('IntersectionObserver', NoopObserver);
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    counts.timelineRenders = 0;
    host.renders = 0;
    host.sent = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('does not render the quest page or the timeline while the person types', async () => {
    render(<QuestPage />);
    await act(async () => {
      await Promise.resolve();
    });
    const pageRenders = host.renders;
    const timelineRenders = counts.timelineRenders;
    expect(timelineRenders).toBeGreaterThan(0);

    await type(TYPED);

    expect(composer().value).toBe(TYPED);
    expect(host.renders).toBe(pageRenders);
    expect(counts.timelineRenders).toBe(timelineRenders);
  });

  it('sends what was typed and clears the composer', async () => {
    render(<QuestPage />);
    await type(TYPED);

    await act(async () => {
      fireEvent.keyDown(composer(), { key: 'Enter', code: 'Enter' });
    });

    expect(host.sent).toEqual([TYPED]);
    expect(composer().value).toBe('');
  });

  it('keeps what was typed when the chat tab is left and reopened', async () => {
    const view = render(<QuestPage />);
    await type(TYPED);

    view.rerender(<QuestPage tab="members" />);
    expect(screen.queryByPlaceholderText('placeholder')).toBeNull();
    view.rerender(<QuestPage />);

    expect(composer().value).toBe(TYPED);
    await act(async () => {
      fireEvent.keyDown(composer(), { key: 'Enter', code: 'Enter' });
    });
    expect(host.sent).toEqual([TYPED]);
    expect(composer().value).toBe('');
  });

  it('does not bring back sent text when the chat tab is reopened', async () => {
    const view = render(<QuestPage />);
    await type(TYPED);
    view.rerender(<QuestPage tab="members" />);
    view.rerender(<QuestPage />);
    await act(async () => {
      fireEvent.keyDown(composer(), { key: 'Enter', code: 'Enter' });
    });

    await type('next');
    view.rerender(<QuestPage tab="members" />);
    view.rerender(<QuestPage />);

    expect(composer().value).toBe('next');
  });

  it('puts the agent mention in front of what was typed', async () => {
    render(<QuestPage />);
    await type(TYPED);

    await act(async () => {
      fireEvent.click(screen.getByTestId('quest-chat-agent-chip'));
    });
    expect(composer().value).toBe(`@agentMentionLabel ${TYPED}`);

    // A second press finds the mention already there.
    await act(async () => {
      fireEvent.click(screen.getByTestId('quest-chat-agent-chip'));
    });
    expect(composer().value).toBe(`@agentMentionLabel ${TYPED}`);
  });

  it('replaces what was typed with a quick prompt', async () => {
    render(<QuestPage />);
    await type(TYPED);

    await act(async () => {
      fireEvent.click(screen.getByText('Suggest milestones'));
    });

    expect(composer().value).toContain('Propose 3 concrete milestones');
    expect(composer().value).not.toContain(TYPED);
  });

  it('still drives a session that owns the text on every keystroke', async () => {
    const onInputChange = vi.fn();
    const session: SpaceQuestDraftPanelSession = {
      spaceSlug: 'sandbox',
      questTitle: 'Quest test',
      messages: NO_MESSAGES,
      input: 'held-by-host',
      onInputChange,
      onSend: () => undefined,
    };
    render(<SpaceQuestChatBody session={session} activeTab="chat" />);

    await act(async () => {
      fireEvent.change(composer(), { target: { value: 'held-by-host!' } });
    });

    expect(onInputChange).toHaveBeenCalledWith('held-by-host!');
    // The host did not take the change, so its text stays.
    expect(composer().value).toBe('held-by-host');
  });
});
