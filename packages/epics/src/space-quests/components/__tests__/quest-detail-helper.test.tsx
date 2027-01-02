// @vitest-environment jsdom

import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  QuestRecord,
  QuestStatus,
  QuestTaskRecord,
  QuestUpdateRecord,
} from '@hypha-platform/core/client';
import {
  ActionCapabilitiesProvider,
  type ActionCapabilitiesValue,
} from '../../../common/action-capabilities';
import { SpaceQuestDetail } from '../space-quest-detail';

const harness = vi.hoisted(() => ({
  personId: 7,
  status: 'active' as QuestStatus,
  chatRoomId: 'room-1' as string | null,
  refreshedRoomId: null as string | null,
  jwt: null as string | null,
  quest: null as QuestRecord | null,
  createRoom: vi.fn(async () => ({ roomId: '!created:room' })),
  joinRoom: vi.fn(async (roomId: string) => roomId),
  ensureQuestRoom: vi.fn(),
  updateAgreementBySlug: vi.fn(async () => undefined),
  setSpaceQuestDraft: vi.fn(),
  openCoherenceChat: vi.fn(),
  openHumanChatPanel: vi.fn(),
  closeCoherenceChat: vi.fn(),
  closeHumanChatPanel: vi.fn(),
  requestQuestChat: vi.fn(),
  dismissQuestChat: vi.fn(),
  closeAiPanel: vi.fn(),
  postUpdate: vi.fn(),
  patchQuest: vi.fn(),
  fetchQuestTask: vi.fn(
    async (_input?: unknown): Promise<QuestTaskRecord | null> => null,
  ),
  chatMode: 'coherence' as 'space' | 'coherence',
}));

function questFixture(): QuestRecord {
  return {
    id: 1,
    uid: 'quest_01h455vb4pex5vsknk084sn02q',
    spaceId: 1,
    spaceSlug: 'sandbox',
    spaceTitle: 'Sandbox',
    slug: 'onboarding',
    name: 'Onboarding',
    goal: 'Keep the saved goal',
    scopeIn: [],
    scopeOut: [],
    scopeInMarkdown: '',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    status: harness.status,
    targetDate: null,
    leadPersonId: 7,
    leadName: 'Ada Lovelace',
    leadAvatarUrl: null,
    creatorPersonId: 7,
    origin: { kind: 'app', clientLabel: null },
    proposalDocumentId: null,
    proposalSlug: null,
    proposalWeb3Id: null,
    proposalStatus: null,
    acceptedAt: null,
    chatRoomId: harness.chatRoomId,
    health: {
      state: 'on_track',
      marker: 50,
      summary: '',
      updatesThisWeek: 0,
      lastUpdateAt: null,
      generatedAt: null,
      daysToTarget: null,
    },
    stewardHealthSummaries: false,
    memberUpdateAlerts: false,
    deliverablesEnabled: false,
    milestones: [
      {
        id: 1,
        questId: 1,
        order: 1,
        name: 'Draft',
        description: 'Notes',
        dueDate: null,
        ownerPersonId: null,
        ownerName: null,
        status: 'not_started',
      },
      {
        id: 2,
        questId: 1,
        order: 2,
        name: 'Review',
        description: '',
        dueDate: null,
        ownerPersonId: null,
        ownerName: null,
        status: 'not_started',
      },
    ],
    members: [
      {
        id: 3,
        questId: 1,
        personId: 7,
        memberName: 'Ada Lovelace',
        memberAvatarUrl: null,
        roleLabel: 'Lead',
        responsibilities: [],
        order: 1,
        isLead: true,
      },
    ],
    deliverables: [],
    updates: [],
    tasks: [],
    latestUpdateLine: null,
    latestUpdateAt: '2026-11-01T00:00:00.000Z',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
}

function updateFixture(
  partial: Partial<QuestUpdateRecord> &
    Pick<QuestUpdateRecord, 'id' | 'text' | 'createdAt'>,
): QuestUpdateRecord {
  return {
    questId: 1,
    authorPersonId: 7,
    authorName: 'Ada Lovelace',
    authorAvatarUrl: null,
    kind: 'post',
    origin: { kind: 'app', clientLabel: null },
    milestoneOrder: null,
    milestoneLabel: null,
    links: [],
    change: null,
    ...partial,
  };
}

function taskFixture(partial: Partial<QuestTaskRecord> = {}): QuestTaskRecord {
  return {
    id: 9,
    questId: 1,
    milestoneId: 1,
    slug: 'write-brief',
    title: 'Write brief',
    description: 'Task notes',
    status: 'todo',
    type: 'engineering',
    assigneeIds: [],
    assignees: [],
    checklist: [],
    activity: [],
    createdByPersonId: 7,
    createdByName: 'Ada',
    createdByAvatarUrl: null,
    chatRoomId: '!task-room:matrix',
    messageCount: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...partial,
  };
}

vi.mock('next/image', () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    <img alt={props.alt ?? ''} src={props.src} />
  ),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    'data-testid': testId,
    'aria-label': ariaLabel,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    'data-testid'?: string;
    'aria-label'?: string;
    className?: string;
  }) => (
    <a
      href={href}
      data-testid={testId}
      aria-label={ariaLabel}
      className={className}
    >
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    getAccessToken: async () => null,
    user: { id: 'user' },
    isLoading: false,
  }),
  useAccessTokenReady: () => ({
    getAccessToken: async () => null,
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
    useMe: () => ({
      person: {
        id: harness.personId,
        name: 'Ada',
        surname: 'Lovelace',
        avatarUrl: null,
      },
    }),
    useJwt: () => ({ jwt: harness.jwt, isLoadingJwt: false }),
    useMatrix: () => ({
      createRoom: harness.createRoom,
      joinRoom: harness.joinRoom,
    }),
    useAgreementMutationsWeb2Rsc: () => ({
      updateAgreementBySlug: harness.updateAgreementBySlug,
    }),
    // QuestDomainControl mounts useSignalWorkflow; without this stub the
    // suite's "no fetch" guards trip on /signal-workflow.
    useSignalWorkflow: () => ({ workflow: undefined }),
    ensureQuestRoom: (...args: unknown[]) =>
      harness.ensureQuestRoom(
        ...(args as [{ spaceSlug: string; questSlug: string }]),
      ),
  };
});

vi.mock('../../../common/human-chat-panel-context', () => ({
  useAiPanel: () => ({ closeAiPanel: harness.closeAiPanel }),
  useHumanChatPanel: () => ({
    openCoherenceChat: harness.openCoherenceChat,
    openHumanChatPanel: harness.openHumanChatPanel,
    closeCoherenceChat: harness.closeCoherenceChat,
    closeHumanChatPanel: harness.closeHumanChatPanel,
    requestQuestChat: harness.requestQuestChat,
    dismissQuestChat: harness.dismissQuestChat,
    setSpaceQuestDraft: harness.setSpaceQuestDraft,
    mode: harness.chatMode,
  }),
}));

vi.mock('../quest-reward-tokens', async () => {
  const actual = await vi.importActual<typeof import('../quest-reward-tokens')>(
    '../quest-reward-tokens',
  );
  return {
    ...actual,
    useQuestRewardTokenCatalog: () => ({ spaceTokens: [] }),
  };
});

vi.mock('../../hooks/use-space-quests', async () => {
  const actual = await vi.importActual<
    typeof import('../../hooks/use-space-quests')
  >('../../hooks/use-space-quests');
  return {
    ...actual,
    useSpaceQuests: () => {
      const current = harness.quest ?? questFixture();
      return {
        overview: {
          quests: [
            {
              ...current,
              slug: 'newer',
              latestUpdateAt: '2026-12-01T00:00:00.000Z',
            },
            current,
            {
              ...current,
              slug: 'older',
              latestUpdateAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        },
        error: null,
        isLoading: false,
        isValidating: false,
        refresh: async () => undefined,
      };
    },
    useSpaceQuestDetail: () => ({
      quest: harness.quest ?? questFixture(),
      isLoading: false,
      error: null,
      viewState: 'ready' as const,
      refresh: async (next?: QuestRecord) => {
        if (next && typeof next === 'object' && 'slug' in next) {
          harness.quest = next;
          return next;
        }
        if (!harness.refreshedRoomId) return undefined;
        return { ...questFixture(), chatRoomId: harness.refreshedRoomId };
      },
    }),
    useQuestSpaceMembers: () => [],
    postSpaceQuestUpdateRequest: (input: {
      body: {
        text: string;
        milestoneOrder?: number | null;
        milestoneLabel?: string | null;
        links?: { label: string; url: string; kind?: string }[];
      };
    }) => harness.postUpdate(input),
    patchSpaceQuestRequest: (input: unknown) => harness.patchQuest(input),
    fetchQuestTaskRequest: (input: unknown) => harness.fetchQuestTask(input),
  };
});

function installPointerCapture() {
  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => undefined;
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => undefined;
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => undefined;
  }
}

class LoadedImage {
  complete = true;
  naturalWidth = 8;
  private currentSrc = '';
  get src() {
    return this.currentSrc;
  }
  set src(value: string) {
    this.currentSrc = value;
  }
  addEventListener() {}
  removeEventListener() {}
}

describe('saved quest helper entry', () => {
  beforeEach(() => {
    vi.stubGlobal('Image', LoadedImage);
    harness.personId = 7;
    harness.status = 'active';
    harness.chatRoomId = 'room-1';
    harness.refreshedRoomId = null;
    harness.jwt = null;
    harness.quest = questFixture();
    harness.createRoom.mockReset();
    harness.createRoom.mockImplementation(async () => ({
      roomId: '!created:room',
    }));
    harness.ensureQuestRoom.mockReset();
    harness.ensureQuestRoom.mockImplementation(async () => ({
      roomId: harness.refreshedRoomId ?? harness.chatRoomId ?? 'room-ensured',
    }));
    harness.joinRoom.mockReset();
    harness.joinRoom.mockImplementation(async (roomId: string) => roomId);
    harness.updateAgreementBySlug.mockReset();
    harness.updateAgreementBySlug.mockResolvedValue(undefined);
    harness.postUpdate.mockImplementation(
      async (input: { body: { text: string } }) => postedQuest(input.body.text),
    );
    harness.fetchQuestTask.mockReset();
    harness.fetchQuestTask.mockResolvedValue(null);
    harness.chatMode = 'coherence';
  });

  afterEach(() => {
    cleanup();
    harness.personId = 7;
    harness.status = 'active';
    harness.chatRoomId = 'room-1';
    harness.refreshedRoomId = null;
    harness.jwt = null;
    harness.quest = questFixture();
    harness.setSpaceQuestDraft.mockReset();
    harness.createRoom.mockReset();
    harness.joinRoom.mockReset();
    harness.updateAgreementBySlug.mockReset();
    harness.openCoherenceChat.mockReset();
    harness.openHumanChatPanel.mockReset();
    harness.closeCoherenceChat.mockReset();
    harness.closeHumanChatPanel.mockReset();
    harness.requestQuestChat.mockReset();
    harness.dismissQuestChat.mockReset();
    harness.closeAiPanel.mockReset();
    harness.postUpdate.mockReset();
    harness.patchQuest.mockReset();
    harness.fetchQuestTask.mockReset();
    harness.chatMode = 'coherence';
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function postedQuest(text: string): QuestRecord {
    const quest = harness.quest ?? questFixture();
    return {
      ...quest,
      updates: [
        {
          id: 50,
          questId: quest.id,
          authorPersonId: 7,
          authorName: 'Ada Lovelace',
          authorAvatarUrl: 'https://example.com/ada.png',
          kind: 'post',
          origin: { kind: 'app', clientLabel: null },
          milestoneOrder: null,
          milestoneLabel: null,
          text,
          links: [],
          change: null,
          createdAt: '2026-11-09T15:04:00.000Z',
        },
        ...quest.updates,
      ],
    };
  }

  function settingsAction(label: string) {
    const labelNode = screen.getByText(label);
    const button =
      labelNode.parentElement?.parentElement?.querySelector('button');
    if (!button) throw new Error(`missing settings action for ${label}`);
    return button;
  }

  it('keeps overview read-only, including the participants list', () => {
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);

    expect(screen.getByTestId('quest-previous').getAttribute('href')).toBe(
      '/en/dho/sandbox/quests/quest/newer',
    );
    expect(screen.getByTestId('quest-next').getAttribute('href')).toBe(
      '/en/dho/sandbox/quests/quest/older',
    );
    expect(screen.queryByTestId('open-quest-helper-button')).toBeNull();
    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull();
    expect(screen.queryByLabelText(/edit quest name/i)).toBeNull();
    expect(screen.queryByTestId('quest-participant-role-0')).toBeNull();
    expect(screen.queryByText('ADD PARTICIPANT')).toBeNull();
    expect(screen.queryByText(/any participant can edit/i)).toBeNull();
    const title = screen.getByRole('heading', { name: 'Onboarding' });
    expect(title.className).toContain('m-0');
    expect(title.className).toContain('text-[22px]');
    expect(title.className).toContain('sm:text-[24px]');
    expect(title.className).toContain('leading-[1.2]');
    expect(
      screen.getByTestId('open-quest-discussion-button').textContent,
    ).toContain('Open discussion');

    const participants = screen.getByTestId('quest-overview-members');
    const participantsHeading = screen.getByRole('heading', {
      name: 'Participants',
    });
    expect(participantsHeading.className).toContain('font-display');
    expect(participantsHeading.className).toContain('text-[15px]');
    expect(participantsHeading.className).not.toMatch(
      /(?:^|\s)uppercase(?:\s|$)/,
    );
    const participantName = participants.querySelector(
      '[data-testid="quest-participant-toggle-3"]',
    );
    expect(participantName?.textContent).toContain('Ada Lovelace');
    expect(participantName?.textContent).toContain('Lead');
    expect(participantName?.className ?? '').not.toMatch(
      /(?:^|\s)uppercase(?:\s|$)/,
    );
    expect(screen.getByTestId('quest-participant-toggle-3').tagName).toBe(
      'BUTTON',
    );

    expect(screen.queryByTestId('quest-overview-deliverables')).toBeNull();
  });

  it('keeps the current tab when moving to the next quest', () => {
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="updates"
      />,
    );
    expect(screen.getByTestId('quest-next').getAttribute('href')).toBe(
      '/en/dho/sandbox/quests/quest/older/updates',
    );
  });

  it('splits goal and scope into separate overview cards', () => {
    harness.quest = {
      ...questFixture(),
      goal: 'Keep the saved goal.\n\nA second paragraph.',
      scopeIn: ['Ship the matcher'],
      scopeInMarkdown: '- Ship the matcher\n- Keep the list',
      scopeOut: ['Rewrite the app'],
      scopeOutMarkdown: '- Rewrite the app',
      successCriteria: 'Members can find the quest.',
    };
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);

    expect(screen.queryByText('Scope & Goal')).toBeNull();
    const goal = screen.getByTestId('quest-overview-goal');
    const scope = screen.getByTestId('quest-overview-scope');
    const success = screen.getByTestId('quest-overview-success');
    expect(goal.querySelector('h2')?.textContent).toBe('overview.goal');
    expect(scope.querySelector('h2')?.textContent).toBe('overview.scope');
    expect(success.querySelector('h2')?.textContent).toBe(
      'overview.successCriteria',
    );
    for (const card of [goal, scope, success]) {
      expect(card.querySelector('h2')?.className).toContain('font-display');
      expect(card.querySelector('h2')?.className).toContain('text-[15px]');
    }
    const body = goal.querySelector('.space-y-3');
    expect(body?.className).toContain('text-2');
    expect(body?.className).toContain('leading-relaxed');
    expect(scope.querySelector('ul')?.className).toContain('space-y-1.5');
    expect(scope.innerHTML).not.toContain('border-border/60');
    expect(scope.textContent).toContain('overview.inScope');
    expect(scope.textContent).toContain('overview.outOfScope');
    expect(scope.textContent).toContain('Ship the matcher');
    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull();

    cleanup();
    harness.quest = {
      ...questFixture(),
      goal: '',
      scopeIn: [],
      scopeInMarkdown: '',
      scopeOut: [],
      scopeOutMarkdown: '',
      successCriteria: '',
    };
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);
    expect(screen.queryByTestId('quest-overview-goal')).toBeNull();
    expect(screen.queryByTestId('quest-overview-scope')).toBeNull();
    expect(screen.queryByTestId('quest-overview-success')).toBeNull();
  });

  it('shows the two latest updates on the overview, with a link to all of them', () => {
    vi.stubEnv('TZ', 'UTC');
    const base = questFixture();
    harness.quest = {
      ...base,
      health: { ...base.health, updatesThisWeek: 3 },
      // Stored order is not relied on: the newest two are picked by date.
      updates: [
        updateFixture({
          id: 11,
          text: 'OLDEST_UPDATE_SENTINEL',
          createdAt: '2026-11-08T08:00:00.000Z',
        }),
        updateFixture({
          id: 13,
          authorPersonId: 8,
          authorName: 'Grace Hopper',
          text: 'RSVP form is live.\n\n- Reminder email\n- Export as `rsvps.csv`',
          createdAt: '2026-11-12T09:30:00.000Z',
        }),
        updateFixture({
          id: 12,
          kind: 'edit_event',
          text: 'Updated Goal.',
          createdAt: '2026-11-10T15:04:00.000Z',
        }),
      ],
    };
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);

    const section = screen.getByTestId('quest-overview-updates');
    expect(section.querySelector('h2')?.textContent).toBe(
      'overview.latestUpdates',
    );
    const cards = within(section).getAllByTestId('quest-update-card');
    expect(cards).toHaveLength(2);
    const [newest, second] = cards as [HTMLElement, HTMLElement];

    expect(newest.textContent).toContain('Grace Hopper');
    expect(within(newest).getByTestId('quest-update-time').textContent).toMatch(
      /^Nov 12 · 9:30\sAM$/,
    );
    expect(newest.querySelector('p')?.textContent).toBe('RSVP form is live.');
    expect(
      [...newest.querySelectorAll('li')].map((item) => item.textContent),
    ).toEqual(['Reminder email', 'Export as rsvps.csv']);

    expect(second.textContent).toContain('Ada Lovelace');
    expect(second.textContent).toContain('Updated Goal.');
    expect(within(second).getByTestId('quest-update-time').textContent).toMatch(
      /^Nov 10 · 3:04\sPM$/,
    );
    expect(screen.queryByText('OLDEST_UPDATE_SENTINEL')).toBeNull();

    const link = within(section).getByTestId('quest-overview-updates-link');
    expect(link.textContent).toBe('overview.allUpdates');
    expect(link.getAttribute('href')).toBe(
      '/en/dho/sandbox/quests/quest/onboarding/updates',
    );
    expect(screen.getByTestId('quest-overview-health').textContent).toContain(
      '3 updates this week',
    );
  });

  it('shows one update on the overview when only one was posted', () => {
    harness.quest = {
      ...questFixture(),
      updates: [
        updateFixture({
          id: 21,
          text: 'created the quest',
          createdAt: '2026-11-08T08:00:00.000Z',
        }),
      ],
    };
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);
    const section = screen.getByTestId('quest-overview-updates');
    expect(within(section).getAllByTestId('quest-update-card')).toHaveLength(1);
    expect(section.textContent).toContain('created the quest');
  });

  it('has no updates card on the overview before the first update', () => {
    harness.quest = { ...questFixture(), updates: [] };
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);
    expect(screen.getByTestId('quest-overview-health')).toBeTruthy();
    expect(screen.queryByTestId('quest-overview-updates')).toBeNull();
    expect(screen.queryByTestId('quest-overview-updates-link')).toBeNull();
    expect(screen.queryByTestId('quest-update-card')).toBeNull();
  });

  it('shows the deliverables card only after the setting is on or items exist', () => {
    const { rerender } = render(
      <SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />,
    );
    expect(screen.queryByTestId('quest-overview-deliverables')).toBeNull();

    harness.quest = { ...questFixture(), deliverablesEnabled: true };
    rerender(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);
    expect(
      screen.getByTestId('quest-overview-deliverables').textContent,
    ).toContain('No deliverables yet');
    expect(
      screen.getByTestId('quest-overview-deliverables-action').textContent,
    ).toBe('Add');

    harness.quest = {
      ...questFixture(),
      deliverablesEnabled: false,
      deliverables: [
        {
          id: 9,
          questId: 1,
          name: 'Spec',
          url: 'https://example.com/spec',
          note: null,
          order: 1,
          updatedByPersonId: null,
          updatedByName: null,
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    };
    rerender(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);
    expect(
      screen.getByTestId('quest-overview-deliverables').textContent,
    ).toContain('Spec');
  });

  it('lets an editor turn deliverables on from settings and keeps stored items visible', () => {
    harness.patchQuest.mockImplementation(
      async (input: { patch: { deliverablesEnabled?: boolean } }) => ({
        ...(harness.quest ?? questFixture()),
        deliverablesEnabled: input.patch.deliverablesEnabled ?? false,
      }),
    );
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="settings"
      />,
    );
    const toggle = screen.getByTestId('quest-settings-deliverables-toggle');
    expect(toggle.textContent).toContain('settings.off');
    fireEvent.click(toggle);
    expect(harness.patchQuest).toHaveBeenCalledWith(
      expect.objectContaining({
        patch: { deliverablesEnabled: true },
      }),
    );

    cleanup();
    harness.quest = {
      ...questFixture(),
      deliverables: [
        {
          id: 9,
          questId: 1,
          name: 'Spec',
          url: null,
          note: null,
          order: 1,
          updatedByPersonId: null,
          updatedByName: null,
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    };
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="settings"
      />,
    );
    const locked = screen.getByTestId('quest-settings-deliverables-toggle');
    expect(locked.textContent).toContain('settings.on');
    expect(locked).toHaveProperty('disabled', true);
  });

  it('read-only (white label): no edit controls, no Settings, no discussion', async () => {
    // Same editor and accepted quest that show every control on the main app.
    harness.quest = { ...questFixture(), deliverablesEnabled: true };
    render(
      <SpaceQuestDetail
        readOnly
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="overview"
      />,
    );
    expect(screen.getByTestId('quest-detail')).toBeTruthy();
    expect(screen.getByTestId('quest-overview-deliverables')).toBeTruthy();
    expect(
      screen.queryByTestId('quest-overview-deliverables-action'),
    ).toBeNull();
    expect(screen.queryByTestId('open-quest-discussion-button')).toBeNull();
    const tabLabels = Array.from(
      document.querySelectorAll('[data-quest-detail-tabs] a'),
    ).map((link) => link.textContent);
    expect(tabLabels.some((label) => label?.startsWith('OVERVIEW'))).toBe(true);
    expect(tabLabels.some((label) => label?.startsWith('UPDATES'))).toBe(true);
    expect(tabLabels.some((label) => label?.startsWith('SETTINGS'))).toBe(
      false,
    );
    // The main app opens the room on its own; a read-only delivery never does.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(harness.openCoherenceChat).not.toHaveBeenCalled();

    cleanup();
    render(
      <SpaceQuestDetail
        readOnly
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="updates"
      />,
    );
    expect(screen.queryByTestId('quest-update-composer')).toBeNull();
    expect(screen.queryByTestId('quest-update-post')).toBeNull();

    cleanup();
    render(
      <SpaceQuestDetail
        readOnly
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="settings"
      />,
    );
    expect(
      screen.queryByTestId('quest-settings-deliverables-toggle'),
    ).toBeNull();
  });

  describe('white label with quest editing (readOnly page, capability on)', () => {
    const caps = (createActions: string[]): ActionCapabilitiesValue => ({
      unsupportedActions: 'hide',
      fullAppOrigin: 'https://app.example',
      pipelineData: true,
      voteLive: true,
      createActions,
    });
    const renderDetail = (
      tab: 'overview' | 'updates' | 'settings',
      createActions: string[],
      hrefs?: { list: string; quest: string },
    ) =>
      render(
        <ActionCapabilitiesProvider value={caps(createActions)}>
          <SpaceQuestDetail
            readOnly
            spaceSlug="sandbox"
            questSlug="onboarding"
            tab={tab}
            hrefs={hrefs}
          />
        </ActionCapabilitiesProvider>,
      );

    it('a member gets the edit controls, Settings and the update form; never the discussion', async () => {
      harness.quest = { ...questFixture(), deliverablesEnabled: true };
      renderDetail('overview', ['quest']);
      expect(
        screen.getByTestId('quest-overview-deliverables-action'),
      ).toBeTruthy();
      expect(screen.queryByTestId('open-quest-discussion-button')).toBeNull();
      const labels = Array.from(
        document.querySelectorAll('[data-quest-detail-tabs] a'),
      ).map((link) => link.textContent);
      expect(labels.some((label) => label?.startsWith('SETTINGS'))).toBe(true);
      // The room is not opened on its own on a host.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(harness.openCoherenceChat).not.toHaveBeenCalled();

      cleanup();
      renderDetail('updates', ['quest']);
      expect(screen.getByTestId('quest-update-composer')).toBeTruthy();

      cleanup();
      renderDetail('settings', ['quest']);
      expect(
        screen.getByTestId('quest-settings-deliverables-toggle'),
      ).toBeTruthy();
    });

    it('a non-member sees none of it (the viewer rule stays the component rule)', () => {
      harness.personId = 99;
      harness.quest = { ...questFixture(), deliverablesEnabled: true };
      renderDetail('updates', ['quest']);
      expect(screen.queryByTestId('quest-update-composer')).toBeNull();
      cleanup();
      renderDetail('overview', ['quest']);
      // As in the main app: the action shows, disabled for a non-member.
      expect(
        screen.getByTestId('quest-overview-deliverables-action'),
      ).toHaveProperty('disabled', true);
      expect(screen.queryByTestId('quest-domain-select')).toBeNull();
    });

    it('a client without `quest` stays read-only', () => {
      harness.quest = { ...questFixture(), deliverablesEnabled: true };
      for (const actions of [[], ['signal', 'compass', 'agreement']]) {
        cleanup();
        renderDetail('overview', actions);
        expect(
          screen.queryByTestId('quest-overview-deliverables-action'),
        ).toBeNull();
        const labels = Array.from(
          document.querySelectorAll('[data-quest-detail-tabs] a'),
        ).map((link) => link.textContent);
        expect(labels.some((label) => label?.startsWith('SETTINGS'))).toBe(
          false,
        );
        cleanup();
        renderDetail('updates', actions);
        expect(screen.queryByTestId('quest-update-composer')).toBeNull();
      }
    });
  });

  describe('white label with chat (readOnly page, discussion on)', () => {
    const caps = (createActions: string[] = []): ActionCapabilitiesValue => ({
      unsupportedActions: 'hide',
      fullAppOrigin: 'https://app.example',
      pipelineData: true,
      voteLive: true,
      createActions,
      discussion: true,
      agentReplies: false,
    });
    const renderDetail = (
      createActions: string[] = [],
      tab: 'overview' | 'tasks' = 'overview',
      taskSlug: string | null = null,
    ) =>
      render(
        <ActionCapabilitiesProvider value={caps(createActions)}>
          <SpaceQuestDetail
            readOnly
            spaceSlug="sandbox"
            questSlug="onboarding"
            tab={tab}
            taskSlug={taskSlug}
          />
        </ActionCapabilitiesProvider>,
      );

    it('shows Open discussion and opens the room as the main app does, without edit controls', async () => {
      harness.quest = { ...questFixture(), deliverablesEnabled: true };
      renderDetail();
      expect(screen.getByTestId('open-quest-discussion-button')).toBeTruthy();
      expect(
        screen.queryByTestId('quest-overview-deliverables-action'),
      ).toBeNull();
      const labels = Array.from(
        document.querySelectorAll('[data-quest-detail-tabs] a'),
      ).map((link) => link.textContent);
      expect(labels.some((label) => label?.startsWith('SETTINGS'))).toBe(false);
      await waitFor(() => {
        expect(harness.openCoherenceChat).toHaveBeenCalledWith(
          'room-1',
          'Onboarding',
          'onboarding',
          'Keep the saved goal',
          'sandbox',
          { channel: 'quest' },
        );
      });
    });

    it('opens a quest without a room through the quest room route', async () => {
      harness.chatRoomId = null;
      harness.quest = questFixture();
      renderDetail();
      fireEvent.click(screen.getByTestId('open-quest-discussion-button'));
      await waitFor(() => {
        expect(harness.openCoherenceChat).toHaveBeenCalledWith(
          'room-ensured',
          'Onboarding',
          'onboarding',
          'Keep the saved goal',
          'sandbox',
          { channel: 'quest' },
        );
      });
      expect(harness.ensureQuestRoom).toHaveBeenCalledWith(
        { spaceSlug: 'sandbox', questSlug: 'onboarding' },
        expect.any(Function),
      );
    });

    it('keeps editing to the `quest` value: both together on such a client', () => {
      harness.quest = { ...questFixture(), deliverablesEnabled: true };
      renderDetail(['quest']);
      expect(screen.getByTestId('open-quest-discussion-button')).toBeTruthy();
      expect(
        screen.getByTestId('quest-overview-deliverables-action'),
      ).toBeTruthy();
    });

    it('opens a task room on its page', async () => {
      const quest = questFixture();
      quest.tasks = [
        {
          id: 5,
          questId: 1,
          milestoneId: 1,
          slug: 'write-brief',
          title: 'Write the brief',
          description: 'One page',
          status: 'todo' as QuestRecord['tasks'][number]['status'],
          type: 'task' as QuestRecord['tasks'][number]['type'],
          assigneeIds: [],
          assignees: [],
          checklist: [],
          activity: [],
          createdByPersonId: 7,
          createdByName: 'Ada Lovelace',
          createdByAvatarUrl: null,
          chatRoomId: '!task:room',
          messageCount: 0,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ];
      harness.quest = quest;
      renderDetail([], 'tasks', 'write-brief');
      await waitFor(() => {
        expect(harness.openCoherenceChat).toHaveBeenCalledWith(
          '!task:room',
          'Write the brief',
          'onboarding',
          'One page',
          'sandbox',
          { channel: 'quest', roomKind: 'quest-task' },
        );
      });
    });
  });

  it('without readOnly the same viewer still edits (main app unchanged)', () => {
    harness.quest = { ...questFixture(), deliverablesEnabled: true };
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="updates"
      />,
    );
    expect(screen.getByTestId('quest-update-composer')).toBeTruthy();
    expect(screen.getByTestId('open-quest-discussion-button')).toBeTruthy();
  });

  it('shows Open discussion for every quest status, including proposed', () => {
    for (const status of [
      'proposed',
      'active',
      'paused',
      'completed',
      'archived',
    ] as const) {
      cleanup();
      harness.status = status;
      harness.chatRoomId = status === 'proposed' ? '!draft:room' : 'room-1';
      harness.personId = 7;
      harness.quest = questFixture();
      render(
        <SpaceQuestDetail
          spaceSlug="sandbox"
          questSlug="onboarding"
          tab="overview"
        />,
      );
      expect(screen.queryByTestId('open-quest-chat-button')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Quest chat' })).toBeNull();
      expect(screen.getByTestId('open-quest-discussion-button')).toBeTruthy();
    }
  });

  it('opens the discussion side panel when the quest detail opens', async () => {
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="overview"
      />,
    );

    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        'room-1',
        'Onboarding',
        'onboarding',
        'Keep the saved goal',
        'sandbox',
        { channel: 'quest' },
      );
    });
    expect(harness.requestQuestChat).not.toHaveBeenCalled();
    expect(harness.openHumanChatPanel).not.toHaveBeenCalled();
  });

  it('opens a task discussion in the task room, not the quest room', async () => {
    const task = taskFixture();
    harness.quest = { ...questFixture(), tasks: [task] };
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="tasks"
        taskSlug="write-brief"
      />,
    );

    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        '!task-room:matrix',
        'Write brief',
        'onboarding',
        'Task notes',
        'sandbox',
        { channel: 'quest', roomKind: 'quest-task' },
      );
    });
    expect(harness.openCoherenceChat).not.toHaveBeenCalledWith(
      'room-1',
      'Onboarding',
      'onboarding',
      'Keep the saved goal',
      'sandbox',
      { channel: 'quest' },
    );
    expect(harness.fetchQuestTask).not.toHaveBeenCalled();
  });

  it('provisions a missing task room and still opens it as a quest-task', async () => {
    const task = taskFixture({ chatRoomId: null });
    harness.quest = { ...questFixture(), tasks: [task] };
    harness.fetchQuestTask.mockResolvedValueOnce(
      taskFixture({ chatRoomId: '!provisioned-task:matrix' }),
    );
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="tasks"
        taskSlug="write-brief"
      />,
    );

    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        '!provisioned-task:matrix',
        'Write brief',
        'onboarding',
        'Task notes',
        'sandbox',
        { channel: 'quest', roomKind: 'quest-task' },
      );
    });
    expect(harness.fetchQuestTask).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'sandbox',
        questSlug: 'onboarding',
        taskSlug: 'write-brief',
      }),
    );
  });

  it('switches from a task room back to the quest room when leaving the task', async () => {
    const task = taskFixture();
    harness.quest = { ...questFixture(), tasks: [task] };
    const view = render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="tasks"
        taskSlug="write-brief"
      />,
    );
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        '!task-room:matrix',
        'Write brief',
        'onboarding',
        'Task notes',
        'sandbox',
        { channel: 'quest', roomKind: 'quest-task' },
      );
    });
    harness.openCoherenceChat.mockClear();

    view.rerender(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="overview"
      />,
    );
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        'room-1',
        'Onboarding',
        'onboarding',
        'Keep the saved goal',
        'sandbox',
        { channel: 'quest' },
      );
    });
    expect(harness.openCoherenceChat).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ roomKind: 'quest-task' }),
    );
  });

  it('switches from the quest room to a task room when opening a task', async () => {
    harness.quest = { ...questFixture(), tasks: [taskFixture()] };
    const view = render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="overview"
      />,
    );
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        'room-1',
        'Onboarding',
        'onboarding',
        'Keep the saved goal',
        'sandbox',
        { channel: 'quest' },
      );
    });
    harness.openCoherenceChat.mockClear();

    view.rerender(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="tasks"
        taskSlug="write-brief"
      />,
    );
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        '!task-room:matrix',
        'Write brief',
        'onboarding',
        'Task notes',
        'sandbox',
        { channel: 'quest', roomKind: 'quest-task' },
      );
    });
  });

  it('opens the quest discussion from Open discussion and has no chat icon', async () => {
    for (const status of [
      'proposed',
      'active',
      'paused',
      'completed',
      'archived',
    ] as const) {
      cleanup();
      harness.openCoherenceChat.mockReset();
      harness.openHumanChatPanel.mockReset();
      harness.requestQuestChat.mockReset();
      harness.createRoom.mockClear();
      harness.status = status;
      harness.chatRoomId = 'room-1';
      harness.quest = questFixture();
      render(
        <SpaceQuestDetail
          spaceSlug="sandbox"
          questSlug="onboarding"
          tab="settings"
        />,
      );

      expect(screen.queryByTestId('open-quest-helper-button')).toBeNull();
      expect(screen.queryByTestId('open-quest-chat-button')).toBeNull();
      expect(screen.queryByText('Quest Helper')).toBeNull();
      fireEvent.click(screen.getByTestId('open-quest-discussion-button'));
      await waitFor(() => {
        expect(harness.openCoherenceChat).toHaveBeenCalledWith(
          'room-1',
          'Onboarding',
          'onboarding',
          'Keep the saved goal',
          'sandbox',
          { channel: 'quest' },
        );
      });
      expect(harness.openHumanChatPanel).not.toHaveBeenCalled();
      expect(harness.requestQuestChat).not.toHaveBeenCalled();
      expect(harness.createRoom).not.toHaveBeenCalled();
    }
  });

  it('opens discussion for a proposed quest, provisioning a room if needed', async () => {
    harness.status = 'proposed';
    harness.chatRoomId = null;
    const quest = questFixture();
    quest.proposalSlug = 'proposal-1';
    harness.quest = quest;
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="overview"
      />,
    );

    expect(screen.getByTestId('open-quest-discussion-button')).toBeTruthy();
    expect(harness.openCoherenceChat).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        'room-ensured',
        'Onboarding',
        'onboarding',
        'Keep the saved goal',
        'sandbox',
        { channel: 'quest' },
      );
    });
    expect(harness.ensureQuestRoom).toHaveBeenCalledWith(
      { spaceSlug: 'sandbox', questSlug: 'onboarding' },
      expect.any(Function),
    );
    expect(harness.createRoom).not.toHaveBeenCalled();
    expect(harness.requestQuestChat).not.toHaveBeenCalled();
  });

  it('opens discussion for a rejected quest', async () => {
    harness.status = 'proposed';
    harness.chatRoomId = '!draft:room';
    const quest = questFixture();
    quest.proposalStatus = 'rejected';
    quest.proposalSlug = 'proposal-1';
    harness.quest = quest;
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="overview"
      />,
    );

    expect(screen.getByTestId('open-quest-discussion-button')).toBeTruthy();
    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        '!draft:room',
        'Onboarding',
        'onboarding',
        'Keep the saved goal',
        'sandbox',
        { channel: 'quest' },
      );
    });
    expect(harness.createRoom).not.toHaveBeenCalled();
  });

  it('shows an error when the discussion room cannot be opened', async () => {
    harness.status = 'active';
    harness.chatRoomId = null;
    harness.jwt = 'token';
    harness.ensureQuestRoom.mockRejectedValueOnce(new Error('unavailable'));
    const quest = questFixture();
    quest.proposalSlug = 'proposal-1';
    harness.quest = quest;
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="overview"
      />,
    );

    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));
    expect(
      await screen.findByText('Discussion could not be opened. Try again.'),
    ).toBeTruthy();
    expect(harness.createRoom).not.toHaveBeenCalled();
    expect(harness.openCoherenceChat).not.toHaveBeenCalled();
    expect(harness.openHumanChatPanel).not.toHaveBeenCalled();
  });

  it('joins a quest room provisioned on refresh before creating one', async () => {
    harness.status = 'active';
    harness.chatRoomId = null;
    harness.refreshedRoomId = '!quest:provisioned';
    harness.jwt = 'token';
    const quest = questFixture();
    quest.proposalSlug = 'proposal-1';
    harness.quest = quest;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="overview"
      />,
    );

    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        '!quest:provisioned',
        'Onboarding',
        'onboarding',
        'Keep the saved goal',
        'sandbox',
        { channel: 'quest' },
      );
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(harness.createRoom).not.toHaveBeenCalled();
    expect(harness.requestQuestChat).not.toHaveBeenCalled();
  });

  it('edits the quest name, participants, and paused health from Settings', () => {
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="settings"
      />,
    );

    expect(screen.queryByText('Quest health')).toBeNull();
    fireEvent.click(settingsAction('Quest name'));
    expect(screen.getByRole('heading', { name: 'Edit name' })).toBeTruthy();

    fireEvent.click(settingsAction('Participants'));
    expect(
      screen.getByRole('heading', { name: 'Edit participants' }),
    ).toBeTruthy();
    expect(screen.getByTestId('quest-participant-role-0')).toBeTruthy();
    expect(screen.getByTestId('quest-new-participant-role')).toBeTruthy();
    expect(screen.getByText('ADD PARTICIPANT')).toBeTruthy();

    cleanup();
    harness.status = 'paused';
    harness.quest = questFixture();
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="settings"
      />,
    );
    fireEvent.click(settingsAction('Quest health'));
    expect(
      screen.getByRole('heading', { name: 'Edit quest health' }),
    ).toBeTruthy();
  });

  it('hides the helper from a viewer who cannot edit', async () => {
    harness.personId = 99;
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="settings"
      />,
    );
    expect(screen.queryByTestId('open-quest-helper-button')).toBeNull();
    expect(screen.queryByTestId('open-quest-chat-button')).toBeNull();
    fireEvent.click(screen.getByTestId('open-quest-discussion-button'));
    await waitFor(() => {
      expect(harness.openCoherenceChat).toHaveBeenCalledWith(
        'room-1',
        'Onboarding',
        'onboarding',
        'Keep the saved goal',
        'sandbox',
        { channel: 'quest' },
      );
    });
    expect(harness.openHumanChatPanel).not.toHaveBeenCalled();
    expect(settingsAction('Quest name')).toHaveProperty('disabled', true);
    expect(settingsAction('Participants')).toHaveProperty('disabled', true);
  });

  it('lists overview milestones in saved order', () => {
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);
    const overview = screen.getByTestId('quest-overview-milestones');
    expect(overview.textContent?.indexOf('Draft')).toBeLessThan(
      overview.textContent?.indexOf('Review') ?? -1,
    );
    expect(overview.textContent).toContain('M1');
    expect(overview.textContent).toContain('M2');
    expect(overview.textContent).not.toContain(
      'Click a milestone to expand its description.',
    );
  });

  it('keeps the status tag and drops the header health label', () => {
    const quest = questFixture();
    const milestone = quest.milestones[0];
    if (!milestone) throw new Error('expected a milestone');
    milestone.ownerName = 'Ada Lovelace';
    milestone.ownerPersonId = 7;
    harness.quest = quest;
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);

    const header = screen
      .getByRole('heading', { name: 'Onboarding' })
      .closest('header');
    expect(header?.textContent).toContain('questStatus.active');
    expect(header?.textContent).not.toMatch(
      /On track|Off track|At risk|Not started/,
    );
    expect(screen.getByTestId('quest-health-label')).toBeTruthy();
    const owner = screen.getByTestId('quest-milestone-owner-1');
    expect(owner.textContent).toContain('Ada Lovelace');
    expect(owner.querySelector('[aria-hidden]')?.textContent).toBe('A');
  });

  it('shows a dated active quest on track in the green part of the bar', () => {
    const quest = questFixture();
    quest.targetDate = '2099-01-01';
    quest.milestones = quest.milestones.map((milestone) => ({
      ...milestone,
      dueDate: '2099-01-01',
    }));
    quest.health = { ...quest.health, marker: 0, state: 'off_track' };
    harness.quest = quest;
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);

    const health = screen.getByTestId('quest-overview-health');
    expect(screen.getByTestId('quest-health-label').textContent).toContain(
      'On track',
    );
    expect(screen.getByTestId('quest-health-scale-start').textContent).toBe(
      'Off track',
    );
    expect(screen.getByTestId('quest-health-scale-end').textContent).toBe(
      'On track',
    );
    expect(health.textContent).not.toMatch(/healthy/i);
    expect(health.innerHTML).toContain('text-success-11');
    expect(
      screen.getByTestId('quest-health-marker').getAttribute('data-marker'),
    ).toBe('80');
    expect(health.querySelector('button')).toBeNull();
  });

  it('shows off track in red when an incomplete milestone has no date', () => {
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);
    const health = screen.getByTestId('quest-overview-health');
    expect(screen.getByTestId('quest-health-label').textContent).toContain(
      'Off track',
    );
    expect(screen.getByTestId('quest-health-scale-start').textContent).toBe(
      'Off track',
    );
    expect(screen.getByTestId('quest-health-scale-end').textContent).toBe(
      'On track',
    );
    expect(health.textContent).not.toMatch(/healthy/i);
    expect(health.innerHTML).toContain('text-error-11');
    expect(
      screen.getByTestId('quest-health-marker').getAttribute('data-marker'),
    ).toBe('15');
  });

  it('shows a completed quest at the end of the health bar without a health tag', () => {
    harness.status = 'completed';
    const quest = questFixture();
    quest.targetDate = '2020-01-01';
    quest.health = { ...quest.health, state: 'off_track', marker: 12 };
    harness.quest = quest;
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);

    const header = screen
      .getByRole('heading', { name: 'Onboarding' })
      .closest('header');
    expect(header?.textContent).toContain('questStatus.completed');
    expect(header?.textContent).not.toMatch(
      /On track|Off track|At risk|Not started/,
    );
    expect(screen.queryByTestId('quest-health-label')).toBeNull();
    const marker = screen.getByTestId('quest-health-marker');
    expect(marker.getAttribute('data-marker')).toBe('100');
    expect(marker.className).toContain('right-0');
  });

  it('shows Rejected instead of Proposed and hides the health tag', () => {
    harness.status = 'proposed';
    const quest = questFixture();
    quest.proposalStatus = 'rejected';
    harness.quest = quest;
    render(<SpaceQuestDetail spaceSlug="sandbox" questSlug="onboarding" />);

    const header = screen
      .getByRole('heading', { name: 'Onboarding' })
      .closest('header');
    expect(header?.textContent).toContain('questStatus.rejected');
    expect(header?.textContent).not.toContain('questStatus.proposed');
    expect(header?.textContent).not.toMatch(/On track|Off track|Not started/);
    expect(screen.queryByTestId('quest-health-label')).toBeNull();
    expect(screen.getByTestId('open-quest-discussion-button')).toBeTruthy();
  });

  it('posts a written update from the milestone menu without a link field', async () => {
    installPointerCapture();
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="updates"
      />,
    );

    const composer = screen.getByTestId('quest-update-composer');
    expect(composer.className).toContain('px-3');
    expect(composer.className).toContain('pt-3');
    expect(composer.innerHTML).toContain('rounded-none');
    expect(composer.innerHTML).toContain('border-border');
    expect(composer.innerHTML).toContain('bg-neutral-1');
    expect(screen.getByLabelText('Share progress').className).toContain('px-3');
    expect(screen.getByLabelText('Share progress').className).toContain(
      'py-2.5',
    );
    expect(screen.queryByLabelText('Link (optional)')).toBeNull();
    expect(composer.querySelector('select')).toBeNull();
    const milestone = screen.getByTestId('quest-update-milestone');
    expect(milestone.className).toContain('px-3');
    expect(milestone.className).toContain('h-10');
    expect(milestone.querySelector('svg')).toBeTruthy();

    const post = screen.getByTestId('quest-update-post');
    expect(post).toHaveProperty('disabled', true);
    fireEvent.pointerDown(milestone, { button: 0, pointerId: 1 });
    fireEvent.click(milestone);
    fireEvent.click(await screen.findByRole('option', { name: 'M1 · Draft' }));
    expect(post).toHaveProperty('disabled', true);

    fireEvent.change(screen.getByLabelText('Share progress'), {
      target: { value: 'Shipped the checklist' },
    });
    expect(post).toHaveProperty('disabled', false);
    fireEvent.click(post);

    expect(await screen.findByText('Shipped the checklist')).toBeTruthy();
    const card = screen.getByTestId('quest-update-card');
    expect(card.textContent).toContain('Ada Lovelace');
    expect(
      card
        .querySelector('[data-testid="quest-update-avatar"] img')
        ?.getAttribute('src'),
    ).toBe('https://example.com/ada.png');
    expect(harness.postUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          text: 'Shipped the checklist',
          milestoneOrder: 1,
          milestoneLabel: 'M1',
          links: [],
        }),
      }),
    );
  });

  it('hides the composer from someone who cannot edit', () => {
    harness.personId = 99;
    render(
      <SpaceQuestDetail
        spaceSlug="sandbox"
        questSlug="onboarding"
        tab="updates"
      />,
    );
    expect(screen.queryByTestId('quest-update-composer')).toBeNull();
    expect(screen.queryByTestId('quest-update-post')).toBeNull();
  });
});
