// @vitest-environment jsdom

import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpaceQuestsSection } from '../space-quests-section';
import {
  ActionCapabilitiesProvider,
  type ActionCapabilitiesValue,
} from '../../../common/action-capabilities';

beforeEach(() => {
  // FeedFilterMenu → Sheet → useIsMobile
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

const harness = vi.hoisted(() => ({
  visible: true,
  drafts: [
    {
      id: 4,
      name: 'Alpha draft',
      updatedAt: new Date().toISOString(),
      authorPersonId: 7,
      authorName: 'Ada Lovelace',
      chatRoomId: null,
    },
    {
      id: 5,
      name: 'Beta draft',
      updatedAt: new Date().toISOString(),
      authorPersonId: 8,
      authorName: 'Grace Hopper',
      chatRoomId: null,
    },
  ],
  deleteQuestDraftRequest: vi.fn().mockResolvedValue(undefined),
  draftsEnabled: [] as boolean[],
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, values?: { when?: string }) =>
    values?.when ? `${key} ${values.when}` : key,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    getAccessToken: async () => 'token',
  }),
  useAccessTokenReady: () => ({
    getAccessToken: async () => 'token',
    isAuthenticated: false,
    isAuthLoading: false,
    accessTokenReady: false,
  }),
}));

vi.mock('@hypha-platform/core/client', () => ({
  DirectionType: { ASC: 'asc', DESC: 'desc' },
  POLL: { BACKGROUND: 0 },
  spaceQuestDetailHref: (lang: string, space: string, slug: string) =>
    `/${lang}/dho/${space}/quests/quest/${slug}`,
  QUEST_LIST_FILTERS: ['active', 'proposed', 'paused', 'completed', 'rejected'],
  questListBucket: (quest: {
    status: string;
    proposalStatus?: string | null;
  }) =>
    quest.status === 'proposed' && quest.proposalStatus === 'rejected'
      ? 'rejected'
      : quest.status,
  isRejectedProposedQuest: (quest: {
    status: string;
    proposalStatus?: string | null;
  }) => quest.status === 'proposed' && quest.proposalStatus === 'rejected',
  useMe: () => ({ person: { id: 7, name: 'Ada', surname: 'Lovelace' } }),
  useSpaceBySlug: () => ({ space: { slug: 'sandbox' } }),
  useSpaceProposalsWeb3Rpc: () => ({ spaceProposalsIds: undefined }),
  useWithdrawnProposalsWeb3Rpc: () => ({
    withdrawnProposalsIds: undefined,
  }),
  formatQuestCalendarDate: () => '',
  questHealthDisplay: () => ({
    dotClass: '',
    textClass: '',
    label: '',
  }),
  useSignalWorkflow: () => ({ workflow: undefined }),
  DEFAULT_SIGNAL_WORKFLOW: {
    statuses: [],
    boards: [
      { slug: 'general', name: 'General', color: 'neutral', position: 0 },
    ],
  },
  resolveEffectiveBoard: (board?: string | null) => board || 'general',
}));

vi.mock('../../../spaces/hooks/use-can-mutate-in-space.web3.rpc', () => ({
  useCanMutateInSpace: () => ({ canMutate: true }),
}));

vi.mock('../../hooks/use-space-quests', () => ({
  useSpaceQuests: () => ({
    overview: {
      quests: [],
      counts: {
        active: 0,
        proposed: 0,
        paused: 0,
        completed: 0,
        rejected: 0,
        archived: 0,
        total: 0,
      },
    },
    isLoading: false,
    error: undefined,
    refresh: vi.fn(),
  }),
  useMyQuestDrafts: (_slug: string, options?: { enabled?: boolean }) => {
    const enabled = options?.enabled !== false;
    harness.draftsEnabled.push(enabled);
    const visible = enabled && harness.visible;
    return { drafts: visible ? harness.drafts : [], visible };
  },
  deleteQuestDraftRequest: harness.deleteQuestDraftRequest,
  useQuestSpaceMembers: () => [],
  findQuestSpaceMember: () => null,
}));

afterEach(() => {
  cleanup();
  harness.visible = true;
  harness.drafts = [
    {
      id: 4,
      name: 'Alpha draft',
      updatedAt: new Date().toISOString(),
      authorPersonId: 7,
      authorName: 'Ada Lovelace',
      chatRoomId: null,
    },
    {
      id: 5,
      name: 'Beta draft',
      updatedAt: new Date().toISOString(),
      authorPersonId: 8,
      authorName: 'Grace Hopper',
      chatRoomId: null,
    },
  ];
  harness.draftsEnabled = [];
  harness.deleteQuestDraftRequest.mockReset();
  harness.deleteQuestDraftRequest.mockResolvedValue(undefined);
});

describe('quest list drafts', () => {
  it('shows space drafts, with continue for members and delete for the author', async () => {
    render(<SpaceQuestsSection spaceSlug="sandbox" />);

    const toolbar = screen.getByTestId('quest-list-toolbar');
    const search = screen.getByTestId('search-quests-input');
    const create = screen.getByTestId('new-quest-button');
    expect(toolbar.contains(search)).toBe(true);
    expect(toolbar.contains(create)).toBe(true);
    expect(toolbar.className).toContain('flex');
    expect(toolbar.className).toContain('items-center');
    expect(search.compareDocumentPosition(create)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(create.getAttribute('href')).toBe(
      '/en/dho/sandbox/quests/new?fresh=1',
    );
    expect(create.textContent).toBe('newQuest');
    const tabs = screen.getByTestId('quest-status-tabs');
    expect(tabs.compareDocumentPosition(toolbar)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByTestId('quest-status-proposed').textContent).toContain(
      'filters.onVoting',
    );
    expect(screen.queryByTestId('quest-board-layout')).toBeNull();
    expect(
      screen
        .getByRole('heading', { level: 1 })
        .closest('header')
        ?.contains(create),
    ).toBe(false);

    expect(screen.getByTestId('quest-draft-4')).toBeTruthy();
    expect(screen.getByText('Alpha draft')).toBeTruthy();
    expect(screen.getByText('Beta draft')).toBeTruthy();
    expect(screen.getByText(/Ada Lovelace/)).toBeTruthy();
    expect(screen.getByText(/Grace Hopper/)).toBeTruthy();
    expect(screen.getAllByText(/drafts\.edited just now/)).toHaveLength(2);
    expect(screen.getByTestId('delete-quest-draft-4')).toBeTruthy();
    expect(screen.queryByTestId('delete-quest-draft-5')).toBeNull();
    expect(
      screen.getByTestId('continue-quest-draft-4').getAttribute('href'),
    ).toBe('/en/dho/sandbox/quests/new?draft=4');

    fireEvent.change(screen.getByTestId('search-quests-input'), {
      target: { value: 'beta' },
    });
    expect(screen.queryByTestId('quest-draft-4')).toBeNull();
    expect(screen.getByTestId('quest-draft-5')).toBeTruthy();

    fireEvent.change(screen.getByTestId('search-quests-input'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByTestId('delete-quest-draft-4'));
    fireEvent.click(screen.getByTestId('confirm-delete-quest-draft'));

    await waitFor(() => {
      expect(harness.deleteQuestDraftRequest).toHaveBeenCalledWith(
        expect.objectContaining({ spaceSlug: 'sandbox', draftId: 4 }),
      );
    });
    expect(screen.queryByTestId('confirm-delete-quest-draft')).toBeNull();
  });

  it('closes the confirm at once and shows an error when delete fails', async () => {
    harness.deleteQuestDraftRequest.mockRejectedValue(new Error('no'));
    render(<SpaceQuestsSection spaceSlug="sandbox" />);
    fireEvent.click(screen.getByTestId('delete-quest-draft-4'));
    fireEvent.click(screen.getByTestId('confirm-delete-quest-draft'));

    await waitFor(() => {
      expect(screen.queryByTestId('confirm-delete-quest-draft')).toBeNull();
    });
    // The confirm closes before the request settles; the error follows it.
    expect(
      (await screen.findByTestId('quest-draft-delete-error')).textContent,
    ).toBe('drafts.deleteFailed');
    expect(screen.getByTestId('quest-draft-4')).toBeTruthy();
  });

  it('hides drafts when nobody is signed in', () => {
    harness.visible = false;
    render(<SpaceQuestsSection spaceSlug="sandbox" />);
    expect(screen.queryByTestId('quest-drafts-list')).toBeNull();
    expect(screen.queryByTestId('quest-column-paused')).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'empty.title',
    );
  });
});

describe('quest list on white label (a capabilities provider)', () => {
  const capabilities = (
    extra: Partial<ActionCapabilitiesValue> = {},
  ): ActionCapabilitiesValue => ({
    unsupportedActions: 'hide',
    fullAppOrigin: 'https://app.example',
    pipelineData: false,
    voteLive: false,
    ...extra,
  });
  const renderIn = (value: ActionCapabilitiesValue) =>
    render(
      <ActionCapabilitiesProvider value={value}>
        <SpaceQuestsSection spaceSlug="sandbox" />
      </ActionCapabilitiesProvider>,
    );

  it('main app: drafts are requested', () => {
    render(<SpaceQuestsSection spaceSlug="sandbox" />);
    expect(harness.draftsEnabled.every(Boolean)).toBe(true);
  });

  it('hide: no New quest and no drafts, not even requested', () => {
    renderIn(capabilities());
    expect(screen.queryByTestId('new-quest-button')).toBeNull();
    expect(screen.queryByText('newQuest')).toBeNull();
    expect(screen.queryByTestId('quest-drafts-list')).toBeNull();
    expect(harness.draftsEnabled.length).toBeGreaterThan(0);
    expect(harness.draftsEnabled.some(Boolean)).toBe(false);
  });

  it('the create actions a host offers today do not make New quest live', () => {
    renderIn(
      capabilities({ createActions: ['signal', 'agreement', 'contribution'] }),
    );
    expect(screen.queryByTestId('new-quest-button')).toBeNull();
    expect(screen.queryByTestId('quest-drafts-list')).toBeNull();
  });

  it('`quest` makes New quest and the drafts live, and only `quest` does', () => {
    renderIn(capabilities({ createActions: ['quest'] }));
    expect(screen.getByTestId('new-quest-button')).toBeTruthy();
    expect(screen.getByTestId('quest-drafts-list')).toBeTruthy();
    expect(harness.draftsEnabled.every(Boolean)).toBe(true);
  });

  it('full-app: New quest is a link to the full app in a new tab', () => {
    renderIn(capabilities({ unsupportedActions: 'full-app' }));
    expect(screen.queryByTestId('new-quest-button')).toBeNull();
    const links = screen
      .getAllByRole('link')
      .filter((link) => link.textContent === 'newQuest');
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.getAttribute('href')).toBe(
        'https://app.example/en/dho/sandbox/quests/new?fresh=1',
      );
      expect(link.getAttribute('target')).toBe('_blank');
    }
    expect(screen.queryByTestId('quest-drafts-list')).toBeNull();
  });
});
