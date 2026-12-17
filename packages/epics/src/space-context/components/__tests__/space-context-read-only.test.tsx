// @vitest-environment jsdom

import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpaceContextSection } from '../space-context-section';
import { SpaceContextSidePanel } from '../space-context-chat-panel';
import {
  ActionCapabilitiesProvider,
  type ActionCapabilitiesValue,
} from '../../../common/action-capabilities';

type Section = {
  sectionKey: string;
  title: string;
  markdown: string;
  ratifiedMarkdown: string | null;
  hasDraftChanges: boolean;
  pendingChange: 'add' | 'remove' | null;
  status: 'draft' | 'proposed' | 'ratified' | 'rejected';
  proposalSlug: string | null;
  contributorCount: number;
  updatedAt: string;
  chatRoomId: string | null;
};

const section = (extra: Partial<Section>): Section => ({
  sectionKey: 'vision',
  title: 'Vision',
  markdown: 'Draft text',
  ratifiedMarkdown: null,
  hasDraftChanges: false,
  pendingChange: null,
  status: 'draft',
  proposalSlug: null,
  contributorCount: 0,
  updatedAt: new Date().toISOString(),
  chatRoomId: null,
  ...extra,
});

const harness = vi.hoisted(() => ({
  canMutate: true,
  panelAvailable: false,
  panelSection: null as unknown,
  openSection: vi.fn(),
  push: vi.fn(),
  sections: [] as unknown[],
  sectionError: undefined as Error | undefined,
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

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: harness.push }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useFormatter: () => ({
    number: (value: number) => String(value),
    relativeTime: () => 'now',
  }),
  useTranslations:
    () =>
    (key: string, values?: { section?: string }): string =>
      values?.section ? `${key} ${values.section}` : key,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ getAccessToken: async () => 'token' }),
}));

vi.mock('@hypha-platform/core/client', () => ({
  POLL: { BACKGROUND: 0 },
  HYPHA_ROOM_TYPES: { context: 'context' },
  SPACE_CONTEXT_SECTION_TITLE_MAX: 80,
  useSpaceBySlug: () => ({ space: { slug: 'sandbox', title: 'Sandbox' } }),
  useMatrix: () => ({ isMatrixAvailable: true }),
  useProposalDetailsWeb3Rpc: () => ({ proposalDetails: undefined }),
  headingForSectionKey: (key: string) => key,
  displaySpaceContextSectionTitle: (section: { title: string }) =>
    section.title,
  officialSectionMarkdown: (s: Section) => s.ratifiedMarkdown,
  isProposableSection: (s: Section) => s.status !== 'proposed',
  sectionMatchesFilter: (s: Section, filter: string) =>
    filter === 'all' ||
    (filter === 'drafts' && s.status === 'draft') ||
    (filter === 'accepted' && s.status === 'ratified') ||
    filter === s.status,
  splitLeadParagraph: (body: string) => ({ lead: body, rest: '' }),
  stripMatchingLeadingHeading: (body: string) => body,
  specialistForSectionKey: () => ({}),
}));

vi.mock('../../../spaces/hooks/use-can-mutate-in-space.web3.rpc', () => ({
  useCanMutateInSpace: () => ({ canMutate: harness.canMutate }),
}));

vi.mock('../../../common/human-chat-panel-context', () => ({
  useHumanChatPanel: () => ({
    panelAvailable: harness.panelAvailable,
    spaceContextSection: harness.panelSection,
    openSpaceContextSection: harness.openSection,
    closeSpaceContextSection: vi.fn(),
  }),
}));

vi.mock('../../../common/matrix-discussion-thread', () => ({
  MatrixDiscussionThread: () => <div data-testid="matrix-thread" />,
}));

vi.mock('../../../common/human-chat-panel/human-chat-panel-header', () => ({
  HumanChatPanelHeader: () => null,
}));

vi.mock('../../../coherence/components/memory-prose', () => ({
  MemoryProse: ({ source }: { source: string }) => <div>{source}</div>,
  InlineText: ({ source }: { source: string }) => <>{source}</>,
}));

vi.mock('../../../common/get-path-function', () => ({
  getProposalPath: (lang: string, slug: string, proposal: string) =>
    `/${lang}/dho/${slug}/agreements/proposal/${proposal}`,
}));

vi.mock('../../hooks/use-space-context-section-agent', () => ({
  useSpaceContextSectionAgent: () => undefined,
}));

vi.mock('../../hooks/use-space-context', () => ({
  useSpaceContext: () => ({
    overview: {
      spaceTitle: 'Sandbox',
      sections: harness.sections,
      removedSections: [],
    },
    error: undefined,
    isLoading: false,
    refresh: vi.fn(),
  }),
  useSpaceContextSection: (_slug: string, key: string) => {
    const found = (harness.sections as Section[]).find(
      (s) => s.sectionKey === key,
    );
    return {
      detail: found ? { section: found } : undefined,
      isLoading: false,
      error: harness.sectionError,
      refresh: vi.fn(),
    };
  },
  revalidateSpaceContext: vi.fn(),
  storeSpaceContextChatRoomRequest: vi.fn(),
  discardSpaceContextSuggestionRequest: vi.fn(),
  setSpaceContextRemovalSuggestedRequest: vi.fn(),
  patchSpaceContextSectionRequest: vi.fn(),
  suggestSpaceContextSectionRequest: vi.fn(),
  proposeSpaceContextSectionsRequest: vi.fn(),
  SpaceContextRequestError: class extends Error {},
}));

const HOST_HIDE: ActionCapabilitiesValue = {
  unsupportedActions: 'hide',
  fullAppOrigin: 'https://app.example',
  pipelineData: true,
  voteLive: true,
  // Every create action a client can enable except `compass`: none of them
  // serves Compass writes.
  createActions: ['signal', 'agreement', 'contribution', 'quest'],
};
const HOST_FULL_APP: ActionCapabilitiesValue = {
  ...HOST_HIDE,
  unsupportedActions: 'full-app',
};
const HOST_COMPASS: ActionCapabilitiesValue = {
  ...HOST_HIDE,
  createActions: ['compass'],
};

function renderSection(
  props: {
    readOnly?: boolean;
    proposeHref?: (keys: string[]) => string;
  },
  capabilities?: ActionCapabilitiesValue,
) {
  const node = <SpaceContextSection spaceSlug="sandbox" {...props} />;
  return render(
    capabilities ? (
      <ActionCapabilitiesProvider value={capabilities}>
        {node}
      </ActionCapabilitiesProvider>
    ) : (
      node
    ),
  );
}

afterEach(() => {
  cleanup();
  harness.canMutate = true;
  harness.panelAvailable = false;
  harness.panelSection = null;
  harness.openSection.mockReset();
  window.history.replaceState(null, '', '/');
  harness.push.mockReset();
  harness.sections = [];
  harness.sectionError = undefined;
});

describe('Compass on the main app (unchanged)', () => {
  it('a member sees add section, submit for voting and the discussion', () => {
    harness.sections = [section({})];
    renderSection({});
    expect(screen.getByText('addSection.open')).toBeTruthy();
    expect(screen.getByLabelText('reader.suggestRemoval')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'propose' }));
    expect(harness.push).toHaveBeenCalledWith('/en/dho/sandbox/compass/create');
    fireEvent.click(screen.getByText('card.openDiscussion'));
    expect(screen.getByTestId('matrix-thread')).toBeTruthy();
    fireEvent.click(screen.getByText('chat.showDraft'));
    expect(screen.getByText('draft.edit')).toBeTruthy();
    expect(screen.getByText('chat.title')).toBeTruthy();
    expect(screen.getByText('chat.propose')).toBeTruthy();
  });

  it('a member of an empty Compass can start the mission', () => {
    renderSection({});
    expect(screen.getByText('empty.startMission')).toBeTruthy();
    expect(screen.getByText('empty.description')).toBeTruthy();
  });

  it('a non-member: no add, no propose; the panel says members only', () => {
    harness.canMutate = false;
    harness.sections = [section({})];
    renderSection({});
    expect(screen.queryByText('addSection.open')).toBeNull();
    expect(screen.queryByRole('button', { name: 'propose' })).toBeNull();
    fireEvent.click(screen.getByText('card.openDiscussion'));
    expect(screen.getByText('chat.membersOnly')).toBeTruthy();
  });
});

describe('Compass read-only (white label)', () => {
  it('a member on a host: no add, no edit, no discussion, no agent', () => {
    harness.sections = [
      section({
        sectionKey: 'mission',
        title: 'Mission',
        ratifiedMarkdown: 'Official mission',
      }),
      section({}),
    ];
    renderSection({ readOnly: true }, HOST_HIDE);
    expect(screen.queryByText('addSection.open')).toBeNull();
    expect(screen.queryByRole('button', { name: 'propose' })).toBeNull();
    // Suggest removal is a write.
    expect(screen.queryByLabelText('reader.suggestRemoval')).toBeNull();
    expect(screen.queryByText('reader.suggestRemoval')).toBeNull();
    // The card opens the section to read.
    expect(screen.queryByText('card.openDiscussion')).toBeNull();
    fireEvent.click(screen.getByText('card.read Vision'));
    const panel = screen.getByRole('complementary');
    expect(within(panel).queryByTestId('matrix-thread')).toBeNull();
    expect(within(panel).queryByText('chat.membersOnly')).toBeNull();
    expect(within(panel).queryByText('chat.title')).toBeNull();
    expect(within(panel).queryByText('chat.propose')).toBeNull();
    // Reading stays: the shared draft opens, without editing.
    expect(within(panel).getByText('chat.draftLabel')).toBeTruthy();
    fireEvent.click(within(panel).getByText('chat.showDraft'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByText('draft.edit')).toBeNull();
  });

  it('the featured mission shows its official text', () => {
    harness.sections = [
      section({
        sectionKey: 'mission',
        title: 'Mission',
        ratifiedMarkdown: 'Official mission',
        status: 'ratified',
      }),
    ];
    renderSection({ readOnly: true }, HOST_HIDE);
    expect(screen.getByText('Official mission')).toBeTruthy();
  });

  it('an empty Compass offers no start mission and promises no discussion', () => {
    renderSection({ readOnly: true }, HOST_HIDE);
    expect(screen.getByText('empty.title')).toBeTruthy();
    expect(screen.queryByText('empty.startMission')).toBeNull();
    expect(screen.queryByText('empty.description')).toBeNull();
  });

  it('a section that fails to load says so', () => {
    harness.sections = [section({})];
    harness.sectionError = new Error('403');
    renderSection({ readOnly: true }, HOST_HIDE);
    fireEvent.click(screen.getByText('card.read Vision'));
    expect(screen.getByText('chat.loadError')).toBeTruthy();
    expect(screen.queryByTestId('matrix-thread')).toBeNull();
  });

  it('full-app: submit for voting is a link to the same page of the full app', () => {
    harness.sections = [section({})];
    renderSection({ readOnly: true }, HOST_FULL_APP);
    const link = screen.getByRole('link', { name: 'propose' });
    expect(link.getAttribute('href')).toBe(
      'https://app.example/en/dho/sandbox/compass/create',
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.queryByText('addSection.open')).toBeNull();
  });

  it('a visitor who is not a member gets no full-app link either', () => {
    harness.canMutate = false;
    harness.sections = [section({})];
    renderSection({ readOnly: true }, HOST_FULL_APP);
    expect(screen.queryByRole('link', { name: 'propose' })).toBeNull();
  });

  it('without a provider, readOnly stays display-only (no capability says otherwise)', () => {
    harness.sections = [section({ pendingChange: 'add' })];
    renderSection({ readOnly: true });
    expect(screen.queryByText('addSection.open')).toBeNull();
    expect(screen.queryByLabelText('reader.suggestRemoval')).toBeNull();
    fireEvent.click(screen.getByText('card.read Vision'));
    expect(screen.queryByText('chat.propose')).toBeNull();
    expect(screen.queryByText('reader.withdrawAddition')).toBeNull();
    fireEvent.click(screen.getByText('chat.showDraft'));
    expect(screen.queryByText('draft.edit')).toBeNull();
  });

  it('a suggested addition offers no withdraw without `compass`', () => {
    harness.sections = [section({ pendingChange: 'add' })];
    renderSection({ readOnly: true }, HOST_HIDE);
    fireEvent.click(screen.getByText('card.read Vision'));
    expect(screen.queryByText('reader.withdrawAddition')).toBeNull();
  });

  it('a proposal link stays (the served proposal detail)', () => {
    harness.sections = [section({ status: 'rejected', proposalSlug: 'p-1' })];
    renderSection({ readOnly: true }, HOST_HIDE);
    expect(
      screen
        .getByRole('link', { name: /card.viewProposal/ })
        .getAttribute('href'),
    ).toBe('/en/dho/sandbox/agreements/proposal/p-1');
  });
});

describe('Compass on a host with chat (white label, discussion on)', () => {
  const HOST_CHAT: ActionCapabilitiesValue = {
    ...HOST_HIDE,
    discussion: true,
    agentReplies: false,
  };

  it('a member opens the discussion, without edit controls', () => {
    harness.sections = [section({})];
    renderSection({ readOnly: true }, HOST_CHAT);
    expect(screen.queryByText('addSection.open')).toBeNull();
    expect(screen.queryByLabelText('reader.suggestRemoval')).toBeNull();
    fireEvent.click(screen.getByText('card.openDiscussion'));
    const panel = screen.getByRole('complementary');
    expect(within(panel).getByTestId('matrix-thread')).toBeTruthy();
    expect(within(panel).getByText('chat.title')).toBeTruthy();
    expect(within(panel).queryByText('chat.propose')).toBeNull();
    fireEvent.click(within(panel).getByText('chat.showDraft'));
    expect(screen.queryByText('draft.edit')).toBeNull();
  });

  it('a visitor who is not a member: the panel says members only', () => {
    harness.canMutate = false;
    harness.sections = [section({})];
    renderSection({ readOnly: true }, HOST_CHAT);
    fireEvent.click(screen.getByText('card.openDiscussion'));
    const panel = screen.getByRole('complementary');
    expect(within(panel).getByText('chat.membersOnly')).toBeTruthy();
    expect(within(panel).queryByTestId('matrix-thread')).toBeNull();
  });

  it('with `compass` too, a member edits and discusses', () => {
    harness.sections = [section({})];
    renderSection(
      { readOnly: true },
      { ...HOST_CHAT, createActions: ['compass'] },
    );
    expect(screen.getByText('addSection.open')).toBeTruthy();
    fireEvent.click(screen.getByText('card.openDiscussion'));
    const panel = screen.getByRole('complementary');
    expect(within(panel).getByTestId('matrix-thread')).toBeTruthy();
    expect(within(panel).getByText('chat.propose')).toBeTruthy();
  });

  it('an empty Compass offers no start mission, with or without `compass`', () => {
    renderSection({ readOnly: true }, HOST_CHAT);
    expect(screen.queryByText('empty.startMission')).toBeNull();
    cleanup();
    renderSection(
      { readOnly: true },
      { ...HOST_CHAT, createActions: ['compass'] },
    );
    expect(screen.getByText('addSection.open')).toBeTruthy();
    expect(screen.queryByText('empty.startMission')).toBeNull();
  });
});

describe('Compass on a host whose client lists `compass` (white label)', () => {
  const wlPropose = (keys: string[]) =>
    keys.length
      ? `/en/compass/create?sections=${keys.join(',')}`
      : '/en/compass/create';

  it('a member can add, suggest removal, edit the draft and propose, without a discussion', () => {
    harness.sections = [section({})];
    renderSection({ readOnly: true, proposeHref: wlPropose }, HOST_COMPASS);
    expect(screen.getByText('addSection.open')).toBeTruthy();
    expect(screen.getByLabelText('reader.suggestRemoval')).toBeTruthy();
    // Submit for voting goes to the tree's own overlay, not the main-app URL.
    fireEvent.click(screen.getByRole('button', { name: 'propose' }));
    expect(harness.push).toHaveBeenCalledWith('/en/compass/create');
    fireEvent.click(screen.getByText('card.read Vision'));
    const panel = screen.getByRole('complementary');
    // No discussion and no section agent (D5): reading-only panel header.
    expect(within(panel).queryByTestId('matrix-thread')).toBeNull();
    expect(within(panel).queryByText('chat.title')).toBeNull();
    expect(within(panel).queryByText('chat.membersOnly')).toBeNull();
    // The panel's Submit for voting preselects the section.
    fireEvent.click(within(panel).getByText('chat.propose'));
    expect(harness.push).toHaveBeenLastCalledWith(
      '/en/compass/create?sections=vision',
    );
    // Editing is the draft dialog.
    fireEvent.click(within(panel).getByText('chat.showDraft'));
    expect(screen.getByText('draft.edit')).toBeTruthy();
  });

  it('a suggested addition can be withdrawn', () => {
    harness.sections = [section({ pendingChange: 'add' })];
    renderSection({ readOnly: true, proposeHref: wlPropose }, HOST_COMPASS);
    fireEvent.click(screen.getByText('card.read Vision'));
    expect(screen.getByText('reader.withdrawAddition')).toBeTruthy();
  });

  it('an empty Compass: add section, but no start mission (it needs the discussion)', () => {
    renderSection({ readOnly: true, proposeHref: wlPropose }, HOST_COMPASS);
    expect(screen.getByText('addSection.open')).toBeTruthy();
    expect(screen.queryByText('empty.startMission')).toBeNull();
    expect(screen.queryByText('empty.description')).toBeNull();
  });

  it('a visitor who is not a member gets no edit control', () => {
    harness.canMutate = false;
    harness.sections = [section({ pendingChange: 'add' })];
    renderSection({ readOnly: true, proposeHref: wlPropose }, HOST_COMPASS);
    expect(screen.queryByText('addSection.open')).toBeNull();
    expect(screen.queryByRole('button', { name: 'propose' })).toBeNull();
    expect(screen.queryByLabelText('reader.suggestRemoval')).toBeNull();
    fireEvent.click(screen.getByText('card.read Vision'));
    expect(screen.queryByText('chat.propose')).toBeNull();
    expect(screen.queryByText('reader.withdrawAddition')).toBeNull();
    fireEvent.click(screen.getByText('chat.showDraft'));
    expect(screen.queryByText('draft.edit')).toBeNull();
  });

  it('a section on voting cannot be changed', () => {
    harness.sections = [section({ status: 'proposed', proposalSlug: 'p-1' })];
    renderSection({ readOnly: true, proposeHref: wlPropose }, HOST_COMPASS);
    expect(screen.queryByLabelText('reader.suggestRemoval')).toBeNull();
    fireEvent.click(screen.getByText('card.read Vision'));
    expect(screen.queryByText('chat.propose')).toBeNull();
  });
});

describe('Compass section in the right panel (white label)', () => {
  const HOST_CHAT: ActionCapabilitiesValue = {
    ...HOST_HIDE,
    discussion: true,
    agentReplies: false,
  };
  const wlPropose = (keys: string[]) =>
    `/en/compass/create?sections=${keys.join(',')}`;

  function renderSidePanel(capabilities: ActionCapabilitiesValue) {
    harness.sections = [section({})];
    return render(
      <ActionCapabilitiesProvider value={capabilities}>
        <SpaceContextSidePanel
          spaceSlug="sandbox"
          sectionKey="vision"
          readOnly
          proposeHref={wlPropose}
          onClose={() => {}}
        />
      </ActionCapabilitiesProvider>,
    );
  }

  it('the card opens the right panel, with the page’s read-only and propose link', () => {
    harness.panelAvailable = true;
    harness.sections = [section({})];
    renderSection({ readOnly: true, proposeHref: wlPropose }, HOST_CHAT);
    fireEvent.click(screen.getByText('card.openDiscussion'));
    expect(harness.openSection).toHaveBeenCalledWith({
      spaceSlug: 'sandbox',
      sectionKey: 'vision',
      readOnly: true,
      proposeHref: wlPropose,
    });
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('a section open beside the cards moves into the panel when the visitor signs in', () => {
    harness.sections = [section({})];
    harness.openSection.mockImplementation((value: unknown) => {
      harness.panelSection = value;
    });
    const page = () => (
      <ActionCapabilitiesProvider value={HOST_CHAT}>
        <SpaceContextSection
          spaceSlug="sandbox"
          readOnly
          proposeHref={wlPropose}
        />
      </ActionCapabilitiesProvider>
    );
    const { rerender } = render(page());
    fireEvent.click(screen.getByText('card.openDiscussion'));
    expect(screen.getByRole('complementary')).toBeTruthy();
    expect(window.location.search).toBe('?section=vision');

    harness.panelAvailable = true;
    rerender(page());
    expect(harness.openSection).toHaveBeenCalledTimes(1);
    expect(harness.openSection).toHaveBeenCalledWith({
      spaceSlug: 'sandbox',
      sectionKey: 'vision',
      readOnly: true,
      proposeHref: wlPropose,
    });
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(window.location.search).toBe('?section=vision');
  });

  it('without `compass`: the discussion, and no edit or propose control', () => {
    renderSidePanel(HOST_CHAT);
    expect(screen.getByTestId('matrix-thread')).toBeTruthy();
    expect(screen.queryByText('chat.propose')).toBeNull();
    fireEvent.click(screen.getByText('chat.showDraft'));
    expect(screen.queryByText('draft.edit')).toBeNull();
  });

  it('with `compass`: Submit for voting goes to the host’s own page', () => {
    renderSidePanel({ ...HOST_CHAT, createActions: ['compass'] });
    fireEvent.click(screen.getByText('chat.propose'));
    expect(harness.push).toHaveBeenCalledWith(
      '/en/compass/create?sections=vision',
    );
  });
});
