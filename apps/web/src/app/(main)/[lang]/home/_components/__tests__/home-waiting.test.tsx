// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  MemberHomeMention,
  MemberHomeProposal,
} from '@hypha-platform/core/member-home-feed';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';

import {
  FIXED_NOW,
  MockLink,
  closedChatPanel,
  homeMention,
  homeProposal,
  translate,
} from './home-test-utils';

const panel = vi.hoisted(() => ({
  current: {
    open: false,
    mode: 'space' as 'space' | 'coherence',
    coherenceRoomId: null as string | null,
  },
}));

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useFormatter: () => ({ relativeTime: () => '42m ago' }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);
vi.mock('@hypha-platform/epics/panel-context', () => ({
  useHumanChatPanel: () => panel.current,
}));
vi.mock('@hypha-platform/core/client', () => ({
  DOCUMENT_LABEL_BADGE_KEYS: { Contribution: 'labels.contribution' },
  normalizeProposalDocumentLabel: (label?: string) => label ?? null,
}));

import { HomeWaitingWidget } from '../home-waiting';

type Props = {
  proposals?: MemberHomeProposal[];
  mentions?: MemberHomeMention[];
  mentionsStatus?: 'loading' | 'ready' | 'unavailable';
  proposalsFailed?: boolean;
  spaceFiltered?: boolean;
  slot?: HomeWidgetSlot;
  onOpenProposal?: (proposal: MemberHomeProposal) => void;
  onOpenMention?: (id: string) => boolean;
  onClearSpaces?: () => void;
  onRetry?: () => void;
};

function widget({
  proposals = [homeProposal()],
  mentions = [],
  mentionsStatus = 'ready',
  proposalsFailed = false,
  spaceFiltered = false,
  slot = 'main',
  onOpenProposal = () => undefined,
  onOpenMention = () => true,
  onClearSpaces = () => undefined,
  onRetry = () => undefined,
}: Props = {}) {
  return (
    <HomeWaitingWidget
      lang="en"
      slot={slot}
      proposals={proposals}
      proposalsFailed={proposalsFailed}
      mentions={mentions}
      mentionsStatus={mentionsStatus}
      spaceFiltered={spaceFiltered}
      onClearSpaces={onClearSpaces}
      onRetry={onRetry}
      onOpenProposal={onOpenProposal}
      onOpenMention={onOpenMention}
    />
  );
}

const rowKinds = () =>
  Array.from(
    document.querySelectorAll(
      '[data-testid="home-proposal-row"], [data-testid="home-mention-row"]',
    ),
  ).map((row) => row.getAttribute('data-testid'));

const tab = (key: string) => screen.getByTestId(`home-waiting-filter-${key}`);

describe('HomeWaitingWidget', () => {
  beforeEach(() => {
    panel.current = closedChatPanel();
  });
  afterEach(cleanup);

  it('shows a proposal with its space, type and time left, and no tally or vote button', () => {
    render(widget());
    const row = screen.getByTestId('home-proposal-row');
    expect(row.tagName).toBe('BUTTON');
    expect(row.textContent).toContain('Hypha Tokenomics');
    expect(row.textContent).toContain(
      'Open a seasonal contributor rewards window',
    );
    expect(row.textContent).toContain('labels.contribution');
    expect(row.textContent).toContain('timeLeftDaysHours:{"days":1,"hours":8}');
    expect(row.textContent).not.toMatch(/vote|quorum|unity/i);
    expect(row.querySelector('button, a')).toBeNull();
  });

  it('opens the proposal modal from the whole row instead of voting inline', () => {
    const proposal = homeProposal();
    const onOpenProposal = vi.fn();
    render(widget({ proposals: [proposal], onOpenProposal }));
    fireEvent.click(screen.getByTestId('home-proposal-row'));
    expect(onOpenProposal).toHaveBeenCalledWith(proposal);
  });

  it('carries the Waiting on you anchor and counts proposals and mentions together', () => {
    render(
      widget({
        proposals: [homeProposal(), homeProposal({ id: 702, slug: 'other' })],
        mentions: [homeMention()],
      }),
    );
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('waiting-on-you');
    expect(heading.textContent).toBe('waitingOnYouTitle:{"count":3}');
    expect(screen.getByText('waitingSubtitle')).toBeTruthy();
    expect(tab('all').textContent).toBe('filterAll(3)');
    expect(tab('proposals').textContent).toBe('filterProposals(2)');
    expect(tab('mentions').textContent).toBe('filterMentions(1)');
    expect(screen.queryByTestId('home-waiting-filter-signals')).toBeNull();
  });

  it('lists proposals and mentions in turn under All', () => {
    render(
      widget({
        proposals: [
          homeProposal({ id: 1, endsAt: '2026-11-18T00:00:00.000Z' }),
          homeProposal({ id: 2, endsAt: '2026-11-16T00:00:00.000Z' }),
        ],
        mentions: [homeMention()],
      }),
    );
    expect(rowKinds()).toEqual([
      'home-proposal-row',
      'home-mention-row',
      'home-proposal-row',
    ]);
  });

  it('narrows to proposals or to mentions from the pills', () => {
    render(
      widget({
        proposals: [homeProposal()],
        mentions: [homeMention(), homeMention({ id: '$mention-2' })],
      }),
    );
    fireEvent.click(tab('mentions'));
    expect(rowKinds()).toEqual(['home-mention-row', 'home-mention-row']);
    fireEvent.click(tab('proposals'));
    expect(rowKinds()).toEqual(['home-proposal-row']);
    fireEvent.click(tab('all'));
    expect(rowKinds()).toHaveLength(3);
  });

  it('shows who mentioned the viewer, where and when, with no Reply button', () => {
    render(widget({ proposals: [], mentions: [homeMention()] }));
    const row = screen.getByTestId('home-mention-row');
    expect(row.tagName).toBe('BUTTON');
    expect(row.getAttribute('aria-label')).toBe(
      'openMention:{"sender":"Gerardo Roza"}',
    );
    expect(row.textContent).toContain('Hypha Platform');
    expect(row.textContent).toContain('mentionTag');
    expect(row.textContent).toContain('42m ago');
    expect(row.textContent).toContain(
      'mentionFromIn:{"sender":"Gerardo Roza","room":"Core Contributors"}',
    );
    expect(row.textContent).toContain(
      '@Vlad can you confirm the Q4 tokenomics quorum threshold?',
    );
    expect(row.textContent).not.toMatch(/reply/i);
    expect(row.querySelector('button, a')).toBeNull();
  });

  it('leads the mention with the space it is from: its mark, then its name', () => {
    render(
      widget({
        proposals: [],
        mentions: [
          homeMention({
            spaceTitle: 'Hypha Energy',
            roomTitle: 'Company presentations ready',
          }),
        ],
      }),
    );
    const row = screen.getByTestId('home-mention-row');
    const name = [...row.querySelectorAll('span')].find(
      (span) =>
        span.children.length === 0 && span.textContent === 'Hypha Energy',
    );
    // The space line, as on a proposal row: the mark and the name together.
    const line = name?.parentElement;
    const mark = line?.firstElementChild;
    expect(line?.children).toHaveLength(2);
    expect(mark).not.toBe(name);
    expect(mark?.getAttribute('aria-hidden')).toBe('true');
    const text = row.textContent ?? '';
    expect(text.indexOf('Hypha Energy')).toBeLessThan(
      text.indexOf('mentionTag'),
    );
    expect(text).toContain(
      'mentionFromIn:{"sender":"Gerardo Roza","room":"Company presentations ready"}',
    );
  });

  it('names an unknown sender and a direct message without a space', () => {
    render(
      widget({
        proposals: [],
        mentions: [
          homeMention({
            senderName: '',
            spaceSlug: null,
            spaceTitle: null,
            spaceLogo: null,
            roomTitle: '',
            text: '',
          }),
        ],
      }),
    );
    const row = screen.getByTestId('home-mention-row');
    expect(row.textContent).toContain('mentionUnknownSender');
    expect(row.textContent).toContain('mentionNoText');
    expect(row.textContent).not.toContain('mentionFromIn');
  });

  it('opens the chat drawer at the mention and highlights the row while it is open', () => {
    const mention = homeMention();
    const other = homeMention({ id: '$mention-2', roomId: '!other:hypha' });
    const onOpenMention = vi.fn(() => true);
    const view = render(
      widget({ proposals: [], mentions: [mention, other], onOpenMention }),
    );
    const [first] = screen.getAllByTestId('home-mention-row');
    fireEvent.click(first!);
    expect(onOpenMention).toHaveBeenCalledWith('$mention-1');
    // The drawer is the app's own panel; Home reads which room it shows.
    panel.current = {
      open: true,
      mode: 'coherence',
      coherenceRoomId: mention.roomId,
    };
    view.rerender(
      widget({ proposals: [], mentions: [mention, other], onOpenMention }),
    );
    const rows = screen.getAllByTestId('home-mention-row');
    expect(rows[0]?.getAttribute('data-selected')).toBe('true');
    expect(rows[1]?.getAttribute('data-selected')).toBeNull();

    panel.current = closedChatPanel();
    view.rerender(
      widget({ proposals: [], mentions: [mention, other], onOpenMention }),
    );
    expect(
      screen
        .getAllByTestId('home-mention-row')[0]
        ?.getAttribute('data-selected'),
    ).toBeNull();
  });

  it('does not highlight a mention that could not be opened', () => {
    const mention = homeMention();
    panel.current = {
      open: true,
      mode: 'coherence',
      coherenceRoomId: mention.roomId,
    };
    render(
      widget({
        proposals: [],
        mentions: [mention],
        onOpenMention: () => false,
      }),
    );
    fireEvent.click(screen.getByTestId('home-mention-row'));
    expect(
      screen.getByTestId('home-mention-row').getAttribute('data-selected'),
    ).toBeNull();
  });

  it('drops a mention once it is answered and leaves the drawer as it is', () => {
    const mention = homeMention();
    const view = render(widget({ proposals: [], mentions: [mention] }));
    fireEvent.click(screen.getByTestId('home-mention-row'));
    panel.current = {
      open: true,
      mode: 'coherence',
      coherenceRoomId: mention.roomId,
    };
    // The viewer replied: the chat session no longer reports the mention.
    view.rerender(widget({ proposals: [], mentions: [] }));
    expect(screen.queryByTestId('home-mention-row')).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'waitingOnYouTitle:{"count":0}',
    );
    expect(panel.current.open).toBe(true);
  });

  it('says everything is done only when mentions were read', () => {
    render(widget({ proposals: [], mentions: [] }));
    expect(screen.getByTestId('home-nothing-waiting').textContent).toBe(
      'waitingEmpty',
    );
  });

  it('still lists proposals, with a note, when mentions cannot be loaded', () => {
    render(widget({ mentionsStatus: 'unavailable' }));
    expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(1);
    expect(screen.getByTestId('home-mentions-unavailable').textContent).toBe(
      'mentionsUnavailable',
    );
    // How many mentions there are is not known: no number, and not a 0.
    expect(tab('mentions').textContent).toBe('filterMentions');
    expect(tab('all').textContent).toBe('filterAll(1)');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'waitingOnYouTitle:{"count":1}',
    );
    fireEvent.click(tab('mentions'));
    expect(screen.getByTestId('home-nothing-waiting').textContent).toBe(
      'mentionsUnavailable',
    );
  });

  it('shows no count that depends on mentions while they are loading', () => {
    render(widget({ mentionsStatus: 'loading' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'waitingOnYou',
    );
    expect(tab('all').textContent).toBe('filterAll');
    expect(tab('proposals').textContent).toBe('filterProposals(1)');
    expect(tab('mentions').textContent).toBe('filterMentions');
    expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(1);
    cleanup();

    render(widget({ mentions: [homeMention()], mentionsStatus: 'ready' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'waitingOnYouTitle:{"count":2}',
    );
    expect(tab('all').textContent).toBe('filterAll(2)');
    expect(tab('mentions').textContent).toBe('filterMentions(1)');
  });

  it('hides the Showing X of Y footer until mentions are read', () => {
    const proposals = [1, 2, 3, 4, 5].map((id) =>
      homeProposal({ id, slug: `p-${id}` }),
    );
    render(widget({ proposals, mentionsStatus: 'loading' }));
    // The total would grow once mentions arrive, so nothing is claimed yet.
    expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(3);
    expect(screen.queryByTestId('home-load-more-count')).toBeNull();
    expect(screen.queryByTestId('home-load-more')).toBeNull();
    // Proposals alone do not depend on mentions.
    fireEvent.click(tab('proposals'));
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":3,"total":5}',
    );
    cleanup();

    render(
      widget({
        proposals,
        mentions: [homeMention(), homeMention({ id: '$mention-2' })],
        mentionsStatus: 'ready',
      }),
    );
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":3,"total":7}',
    );
    expect(screen.getByTestId('home-load-more')).toBeTruthy();
    cleanup();

    render(widget({ proposals, mentionsStatus: 'unavailable' }));
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":3,"total":5}',
    );
  });

  it('does not claim mentions are answered while they are unavailable or loading', () => {
    render(widget({ proposals: [], mentionsStatus: 'unavailable' }));
    expect(screen.getByTestId('home-nothing-waiting').textContent).toBe(
      'waitingProposalsEmpty',
    );
    expect(screen.getByTestId('home-mentions-unavailable')).toBeTruthy();
    cleanup();
    render(widget({ proposals: [], mentionsStatus: 'loading' }));
    expect(screen.getByTestId('home-nothing-waiting').textContent).toBe(
      'waitingProposalsEmpty',
    );
    expect(screen.queryByTestId('home-mentions-unavailable')).toBeNull();
    fireEvent.click(tab('mentions'));
    expect(screen.getByTestId('home-nothing-waiting').textContent).toBe(
      'mentionsLoading',
    );
  });

  it('offers to clear the space filter when it leaves nothing waiting', () => {
    const onClearSpaces = vi.fn();
    render(widget({ proposals: [], spaceFiltered: true, onClearSpaces }));
    expect(screen.getByTestId('home-nothing-waiting').textContent).toContain(
      'waitingEmptyFiltered',
    );
    fireEvent.click(screen.getByRole('button', { name: 'clearFilter' }));
    expect(onClearSpaces).toHaveBeenCalledTimes(1);
  });

  it('keeps mentions and a retry when the proposals failed to load', () => {
    const onRetry = vi.fn();
    render(
      widget({
        proposals: [],
        proposalsFailed: true,
        mentions: [homeMention()],
        onRetry,
      }),
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'couldNotLoad:{"section":"sectionProposals"}',
    );
    expect(screen.getAllByTestId('home-mention-row')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows three rows and loads the rest, starting over when the pill changes', () => {
    render(
      widget({
        proposals: [1, 2, 3].map((id) => homeProposal({ id, slug: `p-${id}` })),
        mentions: [1, 2].map((id) => homeMention({ id: `$m-${id}` })),
      }),
    );
    expect(rowKinds()).toHaveLength(3);
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":3,"total":5}',
    );
    expect(screen.getByTestId('home-load-more').textContent).toBe(
      'loadMore:{"count":2}',
    );
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(rowKinds()).toHaveLength(5);
    fireEvent.click(tab('proposals'));
    expect(rowKinds()).toHaveLength(3);
    expect(screen.queryByTestId('home-load-more-count')).toBeNull();
  });

  it('renders the same rows in the rail', () => {
    render(widget({ slot: 'rail', mentions: [homeMention()] }));
    expect(
      screen
        .getByTestId('home-widget-waiting-on-you')
        .getAttribute('data-home-slot'),
    ).toBe('rail');
    expect(rowKinds()).toEqual(['home-proposal-row', 'home-mention-row']);
  });
});
