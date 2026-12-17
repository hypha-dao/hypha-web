// @vitest-environment jsdom

import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpaceQuestCreateDraft } from '../space-quest-create-draft';
import { questCreateSessionKey } from '../../utils/quest-create-session';

const SPACE = 'sandbox';

const { SpaceQuestRequestError, harness } = vi.hoisted(() => {
  class SpaceQuestRequestError extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly code: string | null,
      readonly path: Array<string | number> | null = null,
      readonly draft: {
        id: number;
        updatedAt: string;
        authorPersonId: number;
        payload: Record<string, unknown>;
      } | null = null,
    ) {
      super(message);
      this.name = 'SpaceQuestRequestError';
    }
  }
  return {
    SpaceQuestRequestError,
    harness: {
      saveQuestDraftRequest: vi.fn(),
      getQuestDraftRequest: vi.fn(),
      deleteQuestDraftRequest: vi.fn(),
      ensureQuestDraftRoom: vi.fn(),
      openCoherenceChat: vi.fn(),
      dismissQuestChat: vi.fn(),
      setSpaceQuestDraft: vi.fn(),
      requestQuestChat: vi.fn(),
      push: vi.fn(),
      coherenceChannel: null as 'quest' | null,
      person: { id: 7, name: 'Vlad', surname: 'Hramtsov' },
    },
  };
});

vi.mock('next/image', () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    <img alt={props.alt ?? ''} />
  ),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
  }: {
    children: React.ReactNode;
    href: string;
  }) => <a href={href}>{children}</a>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: harness.push }),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) =>
    ((
      {
        'drafts.conflictBody':
          'This draft was updated by someone else. Your edits are still here.',
        'drafts.reloadTheirVersion': 'Reload their version',
        'drafts.keepMineOverwrite': 'Keep mine and overwrite',
        'drafts.leaveWithoutDeleting': 'Leave without deleting',
        'drafts.leaveBody':
          'Your local copy is cleared. The saved draft stays in the space.',
        'drafts.discard': 'Discard',
        'drafts.keep': 'Keep draft',
        'drafts.keepTitle': 'Keep this draft?',
        'drafts.keepBody':
          'You can continue this quest later from Drafts. Discard removes it.',
        'drafts.deleteFailed':
          'Could not delete that draft. It is back in the list.',
        'drafts.savedAuto': 'Draft saved automatically',
        'drafts.saving': 'Saving…',
        'drafts.notSaved': 'Not saved yet',
        'drafts.retry': "Couldn't save. Retry",
        'drafts.hintFill':
          'Fills in live as you chat · click any section to edit',
        'drafts.notSetChat': 'Not set yet — reply in chat or click to edit',
        'confirm.submit': 'Submit for voting',
      } as Record<string, string>
    )[key] ?? key),
}));

vi.mock('wagmi', () => ({
  useConfig: () => ({}),
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    getAccessToken: async () => 'token',
    user: { id: 'user-1' },
    isLoading: false,
  }),
  useAccessTokenReady: () => ({
    getAccessToken: async () => 'token',
    isAuthenticated: true,
    isAuthLoading: false,
    accessTokenReady: true,
  }),
}));

vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  return {
    ...actual,
    ensureQuestDraftRoom: harness.ensureQuestDraftRoom,
    useCreateAgreementOrchestrator: () => ({
      createAgreement: vi.fn(),
      updateAgreementBySlug: vi.fn(),
      agreement: null,
      isPending: false,
      progress: 0,
      currentAction: '',
      reset: vi.fn(),
    }),
    useJwt: () => ({ jwt: 'token' }),
    useMe: () => ({
      person: harness.person,
    }),
    useSpaceBySlug: () => ({
      space: { id: 3, title: 'Sandbox', slug: SPACE },
    }),
  };
});

vi.mock('../../../common/human-chat-panel-context', () => ({
  useAiPanel: () => ({ closeAiPanel: vi.fn() }),
  useHumanChatPanel: () => ({
    open: false,
    panelAvailable: true,
    openHumanChatPanel: vi.fn(),
    closeHumanChatPanel: vi.fn(),
    closeCoherenceChat: vi.fn(),
    openCoherenceChat: (...args: unknown[]) => {
      harness.coherenceChannel = 'quest';
      return harness.openCoherenceChat(...args);
    },
    requestQuestChat: harness.requestQuestChat,
    dismissQuestChat: harness.dismissQuestChat,
    setSpaceQuestDraft: harness.setSpaceQuestDraft,
    coherenceChannel: harness.coherenceChannel,
  }),
}));

vi.mock('../../hooks/use-space-quests', () => ({
  useQuestSpaceMembers: () => [],
  toQuestSpaceMemberPersons: () => [],
  findQuestSpaceMember: () => null,
  findQuestSpaceMemberId: () => null,
  createSpaceQuestRequest: vi.fn(),
  deleteSpaceQuestRequest: vi.fn(),
  patchSpaceQuestRequest: vi.fn(),
  revalidateDocumentBySlug: vi.fn(),
  getQuestDraftRequest: harness.getQuestDraftRequest,
  saveQuestDraftRequest: harness.saveQuestDraftRequest,
  deleteQuestDraftRequest: harness.deleteQuestDraftRequest,
  SpaceQuestRequestError,
}));

function emptyDraft(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Shared garden',
    goal: 'Grow food together',
    scopeIn: [],
    scopeOut: [],
    scopeInMarkdown: '',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    milestones: [],
    leadName: 'Vlad Hramtsov (you)',
    selectedLeadPersonId: 7,
    members: [],
    targetDate: '2026-01-01',
    ...overrides,
  };
}

function matchingPayload() {
  return {
    draft: emptyDraft(),
    messages: [
      {
        id: 'helper-1',
        role: 'member',
        senderName: 'Quest Helper',
        text: 'What is the goal?',
        timestamp: '2026-12-12T07:00:00.000Z',
      },
      {
        id: 'user-1',
        role: 'user',
        text: 'Grow food together',
        timestamp: '2026-12-12T07:01:00.000Z',
      },
    ],
    step: 1,
    pending: null,
  };
}

function seedSession({
  draftId = 9,
  updatedAt = '2026-12-12T08:00:00.000Z',
  authorPersonId = 7,
  conflict = false,
  conflictDraft = null,
}: {
  draftId?: number | null;
  updatedAt?: string | null;
  authorPersonId?: number | null;
  conflict?: boolean;
  conflictDraft?: {
    id: number;
    updatedAt: string;
    payload: Record<string, unknown>;
  } | null;
} = {}) {
  window.sessionStorage.setItem(
    questCreateSessionKey(SPACE),
    JSON.stringify({
      ...matchingPayload(),
      checkpoint: null,
      draftId,
      updatedAt,
      authorPersonId,
      conflict,
      conflictDraft,
    }),
  );
}

const conflictDraft = {
  id: 9,
  name: 'Their garden',
  updatedAt: '2026-12-12T08:05:00.000Z',
  authorPersonId: 2,
  authorName: 'Ada Lovelace',
  chatRoomId: '!draft:example.org',
  payload: {
    draft: emptyDraft({
      name: 'Their garden',
      goal: 'Ada wrote this goal',
    }),
    messages: [],
    step: 0,
    pending: null,
  },
};

beforeEach(() => {
  window.sessionStorage.clear();
  harness.saveQuestDraftRequest.mockReset();
  harness.getQuestDraftRequest.mockReset();
  harness.deleteQuestDraftRequest.mockReset();
  harness.ensureQuestDraftRoom.mockReset();
  harness.openCoherenceChat.mockReset();
  harness.dismissQuestChat.mockReset();
  harness.setSpaceQuestDraft.mockReset();
  harness.requestQuestChat.mockReset();
  harness.push.mockReset();
  harness.coherenceChannel = null;
  harness.person = { id: 7, name: 'Vlad', surname: 'Hramtsov' };
  harness.saveQuestDraftRequest.mockResolvedValue({
    id: 9,
    name: 'Shared garden',
    updatedAt: '2026-12-12T08:01:00.000Z',
    authorPersonId: 7,
    payload: {},
  });
  harness.getQuestDraftRequest.mockResolvedValue({
    id: 9,
    name: 'Shared garden',
    updatedAt: '2026-12-12T08:00:00.000Z',
    authorPersonId: 7,
    authorName: 'Vlad Hramtsov',
    chatRoomId: null,
    payload: {},
  });
  harness.deleteQuestDraftRequest.mockResolvedValue(undefined);
  harness.ensureQuestDraftRoom.mockResolvedValue({ roomId: '!draft:hs' });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe('collaborative quest create drafts', () => {
  it('shows a conflict banner instead of saved after a 409', async () => {
    harness.saveQuestDraftRequest.mockRejectedValue(
      new SpaceQuestRequestError(
        'Quest draft was updated by someone else.',
        409,
        'conflict',
        null,
        conflictDraft,
      ),
    );
    seedSession();
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');

    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));

    await waitFor(
      () => {
        expect(
          screen.getByTestId('quest-draft-save-status').textContent,
        ).toContain(
          'This draft was updated by someone else. Your edits are still here.',
        );
      },
      { timeout: 2000 },
    );
    expect(
      screen.getByTestId('quest-draft-save-status').textContent,
    ).not.toContain('Draft saved automatically');
    expect(screen.getByTestId('quest-draft-reload-theirs')).toBeTruthy();
    expect(screen.getByTestId('quest-draft-keep-mine')).toBeTruthy();
    expect(screen.getByTestId('draft-section-name').textContent).toContain(
      'Shared garden',
    );
    expect(harness.openCoherenceChat).not.toHaveBeenCalled();
  });

  it('keeps local edits until the viewer reloads their version', async () => {
    harness.saveQuestDraftRequest.mockRejectedValue(
      new SpaceQuestRequestError(
        'Quest draft was updated by someone else.',
        409,
        'conflict',
        null,
        conflictDraft,
      ),
    );
    seedSession();
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    fireEvent.click(await screen.findByTestId('open-quest-discussion-button'));
    await screen.findByTestId('quest-draft-reload-theirs');
    fireEvent.click(screen.getByTestId('quest-draft-reload-theirs'));

    await waitFor(() => {
      expect(screen.getByTestId('draft-section-name').textContent).toContain(
        'Their garden',
      );
    });
    expect(screen.getByTestId('draft-section-goal').textContent).toContain(
      'Ada wrote this goal',
    );
  });

  it('opens the Matrix draft room immediately from Open discussion', async () => {
    seedSession();
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');

    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));

    await waitFor(() => {
      expect(harness.ensureQuestDraftRoom).toHaveBeenCalledWith(
        { spaceSlug: SPACE, draftId: 9 },
        expect.any(Function),
      );
    });
    expect(harness.dismissQuestChat).toHaveBeenCalled();
    expect(
      harness.setSpaceQuestDraft.mock.calls.some((call) => call[0] === null),
    ).toBe(true);
    expect(harness.openCoherenceChat).toHaveBeenCalledWith(
      '!draft:hs',
      'Shared garden',
      'draft:9',
      'Grow food together',
      SPACE,
      { channel: 'quest' },
    );
  });

  it('keeps Matrix discussion open when the draft session updates', async () => {
    seedSession();
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    fireEvent.click(await screen.findByTestId('open-quest-discussion-button'));
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalled();
    });
    harness.setSpaceQuestDraft.mockClear();
    harness.requestQuestChat.mockClear();

    fireEvent.click(screen.getByTestId('draft-section-name'));
    fireEvent.change(screen.getByPlaceholderText('e.g. Onboarding matcher'), {
      target: { value: 'Shared garden v2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.getByTestId('draft-section-name').textContent).toContain(
        'Shared garden v2',
      );
    });
    expect(harness.requestQuestChat).not.toHaveBeenCalled();
    expect(
      harness.setSpaceQuestDraft.mock.calls.every((call) => call[0] === null),
    ).toBe(true);
  });

  it('does not label another member as (you) on the LEAD card', async () => {
    harness.person = { id: 11, name: 'Ada', surname: 'Lovelace' };
    harness.getQuestDraftRequest.mockResolvedValue({
      id: 94,
      name: 'Shared garden',
      updatedAt: '2026-12-12T08:00:00.000Z',
      authorPersonId: 7,
      authorName: 'Vlad Hramtsov',
      chatRoomId: null,
      payload: {
        draft: emptyDraft({ leadName: 'Vlad Hramtsov (you)' }),
        messages: [],
        step: 0,
        pending: null,
      },
    });

    render(<SpaceQuestCreateDraft spaceSlug={SPACE} resumeDraftId={94} />);

    await waitFor(() => {
      expect(screen.queryByTestId('quest-draft-loading')).toBeNull();
    });
    const lead = screen.getByTestId('draft-section-lead');
    expect(lead.textContent).toContain('Vlad Hramtsov');
    expect(lead.textContent).not.toContain('(you)');
    expect(screen.queryByText('Vlad Hramtsov (you)')).toBeNull();
  });

  it('waits for an in-flight save before opening discussion', async () => {
    seedSession();
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');

    const resolvers: Array<(value: unknown) => void> = [];
    harness.saveQuestDraftRequest.mockReset();
    harness.saveQuestDraftRequest.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );
    harness.ensureQuestDraftRoom.mockClear();
    harness.openCoherenceChat.mockClear();
    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));

    await waitFor(() => {
      expect(resolvers.length).toBeGreaterThan(0);
    });
    expect(harness.ensureQuestDraftRoom).not.toHaveBeenCalled();
    expect(harness.openCoherenceChat).not.toHaveBeenCalled();

    const saved = {
      id: 9,
      name: 'Shared garden',
      updatedAt: '2026-12-12T08:02:00.000Z',
      authorPersonId: 7,
      payload: {},
    };
    for (const resolve of resolvers) resolve(saved);

    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalled();
    });
  });

  it('persists the loaded updatedAt so a later save can send it', async () => {
    seedSession({ updatedAt: null });
    harness.getQuestDraftRequest.mockResolvedValue({
      id: 9,
      name: 'Shared garden',
      updatedAt: '2026-12-12T08:00:00.000Z',
      authorPersonId: 7,
      authorName: 'Vlad Hramtsov',
      chatRoomId: null,
      payload: matchingPayload(),
    });
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');

    await waitFor(() => {
      const stored = JSON.parse(
        window.sessionStorage.getItem(questCreateSessionKey(SPACE)) ?? '{}',
      );
      expect(stored.updatedAt).toBe('2026-12-12T08:00:00.000Z');
      expect(stored.authorPersonId).toBe(7);
      expect(stored.conflict).not.toBe(true);
    });
    expect(harness.getQuestDraftRequest).toHaveBeenCalledWith(
      expect.objectContaining({ spaceSlug: SPACE, draftId: 9 }),
    );
  });

  it('keeps local edits when a versionless snapshot does not match the server payload', async () => {
    harness.getQuestDraftRequest.mockResolvedValue(conflictDraft);
    seedSession({ updatedAt: null });
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');

    await waitFor(() => {
      expect(screen.getByTestId('quest-draft-reload-theirs')).toBeTruthy();
    });
    expect(screen.getByTestId('draft-section-name').textContent).toContain(
      'Shared garden',
    );
    expect(screen.getByTestId('draft-section-name').textContent).not.toContain(
      'Their garden',
    );
    expect(screen.getByTestId('quest-draft-save-status').textContent).toContain(
      'This draft was updated by someone else. Your edits are still here.',
    );
    const stored = JSON.parse(
      window.sessionStorage.getItem(questCreateSessionKey(SPACE)) ?? '{}',
    );
    expect(stored.conflict).toBe(true);
    expect(stored.updatedAt).not.toBe(conflictDraft.updatedAt);
    expect(stored.draft.name).toBe('Shared garden');
  });

  it('does not let Open discussion overwrite a versionless conflict', async () => {
    harness.getQuestDraftRequest.mockResolvedValue(conflictDraft);
    seedSession({ updatedAt: null, conflict: true });
    const view = render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');
    await waitFor(() => {
      expect(screen.getByTestId('quest-draft-reload-theirs')).toBeTruthy();
    });
    harness.saveQuestDraftRequest.mockClear();
    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));

    expect(screen.getByTestId('quest-draft-reload-theirs')).toBeTruthy();
    expect(screen.getByTestId('draft-section-name').textContent).toContain(
      'Shared garden',
    );
    expect(harness.saveQuestDraftRequest).not.toHaveBeenCalled();
    expect(harness.ensureQuestDraftRoom).not.toHaveBeenCalled();
    expect(harness.openCoherenceChat).not.toHaveBeenCalled();
    const stored = JSON.parse(
      window.sessionStorage.getItem(questCreateSessionKey(SPACE)) ?? '{}',
    );
    expect(stored.updatedAt).not.toBe(conflictDraft.updatedAt);

    view.unmount();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(harness.saveQuestDraftRequest).not.toHaveBeenCalled();
    expect(
      JSON.parse(
        window.sessionStorage.getItem(questCreateSessionKey(SPACE)) ?? '{}',
      ).updatedAt,
    ).not.toBe(conflictDraft.updatedAt);
  });

  it('keeps conflicted local edits when reloading with ?draft=N', async () => {
    harness.getQuestDraftRequest.mockResolvedValue(conflictDraft);
    seedSession({
      conflict: true,
      conflictDraft: {
        id: conflictDraft.id,
        updatedAt: conflictDraft.updatedAt,
        payload: conflictDraft.payload,
      },
    });
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} resumeDraftId={9} />);

    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');
    expect(screen.getByTestId('draft-section-name').textContent).not.toContain(
      'Their garden',
    );
    expect(screen.getByTestId('quest-draft-reload-theirs')).toBeTruthy();
    expect(screen.getByTestId('quest-draft-keep-mine')).toBeTruthy();
    expect(screen.getByTestId('quest-draft-save-status').textContent).toContain(
      'This draft was updated by someone else. Your edits are still here.',
    );
    expect(harness.getQuestDraftRequest).toHaveBeenCalledWith(
      expect.objectContaining({ spaceSlug: SPACE, draftId: 9 }),
    );
  });

  it('lets a non-author leave without deleting the shared draft', async () => {
    seedSession({ authorPersonId: 2 });
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');

    fireEvent.click(screen.getByTestId('cancel-quest-button'));
    expect(screen.getByText('Leave without deleting')).toBeTruthy();
    expect(
      screen.getByText(
        'Your local copy is cleared. The saved draft stays in the space.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('discard-quest-draft-button'));

    await waitFor(() => {
      expect(harness.push).toHaveBeenCalledWith('/en/dho/sandbox/quests');
    });
    expect(harness.deleteQuestDraftRequest).not.toHaveBeenCalled();
    expect(
      window.sessionStorage.getItem(questCreateSessionKey(SPACE)),
    ).toBeNull();
  });

  it('keeps the author in the discard dialog when delete fails', async () => {
    harness.deleteQuestDraftRequest.mockRejectedValueOnce(new Error('nope'));
    seedSession({ authorPersonId: 7 });
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    fireEvent.click(await screen.findByTestId('cancel-quest-button'));
    fireEvent.click(screen.getByTestId('discard-quest-draft-button'));

    expect(await screen.findByTestId('quest-draft-discard-error')).toBeTruthy();
    expect(harness.push).not.toHaveBeenCalled();
    expect(screen.getByTestId('discard-quest-draft-button')).toBeTruthy();
  });

  it('reloads their version after restoring a conflicted session', async () => {
    harness.getQuestDraftRequest.mockResolvedValue(conflictDraft);
    seedSession({ conflict: true });
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');
    fireEvent.click(await screen.findByTestId('quest-draft-reload-theirs'));

    await waitFor(() => {
      expect(screen.getByTestId('draft-section-name').textContent).toContain(
        'Their garden',
      );
    });
    expect(screen.getByTestId('draft-section-goal').textContent).toContain(
      'Ada wrote this goal',
    );
    expect(screen.queryByTestId('quest-draft-reload-theirs')).toBeNull();
    expect(screen.queryByTestId('quest-draft-keep-mine')).toBeNull();
  });

  it('overwrites with local edits after restoring a conflicted session', async () => {
    harness.getQuestDraftRequest.mockResolvedValue(conflictDraft);
    seedSession({ conflict: true });
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(
      (await screen.findByTestId('draft-section-name')).textContent,
    ).toContain('Shared garden');
    fireEvent.click(await screen.findByTestId('quest-draft-keep-mine'));

    await waitFor(() => {
      expect(harness.saveQuestDraftRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          spaceSlug: SPACE,
          id: 9,
          expectedUpdatedAt: conflictDraft.updatedAt,
        }),
      );
    });
    const payload = harness.saveQuestDraftRequest.mock.calls.find(
      (call) => call[0]?.expectedUpdatedAt === conflictDraft.updatedAt,
    )?.[0]?.payload;
    expect(payload?.draft?.name).toBe('Shared garden');
    expect(payload?.draft?.goal).toBe('Grow food together');
  });

  it('falls back to retry when a restored conflict can no longer load the server draft', async () => {
    harness.getQuestDraftRequest.mockRejectedValue(new Error('gone'));
    seedSession({ conflict: true });
    render(<SpaceQuestCreateDraft spaceSlug={SPACE} />);
    expect(await screen.findByTestId('quest-draft-save-status')).toBeTruthy();
    await waitFor(() => {
      expect(
        screen.getByTestId('quest-draft-save-status').textContent,
      ).toContain("Couldn't save. Retry");
    });
    expect(screen.queryByTestId('quest-draft-reload-theirs')).toBeNull();
  });
});
