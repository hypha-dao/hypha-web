// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyDraftItem } from '@hypha-platform/core/client';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';

import {
  FIXED_NOW,
  MockLink,
  homeDrafts,
  homeProposalDraft,
  homeQuestDraft,
  homeSpace,
  resetHomeDrafts,
} from './home-test-utils';

// Every text carries its namespace, so a test can tell the quest wording from
// the proposal wording: `SpaceQuests.drafts.untitled`, `ProposalDrafts.untitled`.
vi.mock('next-intl', () => ({
  useTranslations:
    (namespace: string) => (key: string, values?: Record<string, unknown>) =>
      values
        ? `${namespace}.${key}:${JSON.stringify(values)}`
        : `${namespace}.${key}`,
  useNow: () => FIXED_NOW,
  useFormatter: () => ({
    relativeTime: (date: Date) => `rel:${date.toISOString()}`,
  }),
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
vi.mock(
  '../use-home-drafts',
  async () => (await import('./home-test-utils')).homeUseDraftsStubs,
);
// The real registry and paths: the type labels and the addresses under test
// are the ones the create forms and the space's own draft lists use.
vi.mock('@hypha-platform/core/client', async () => ({
  ...(await import(
    '../../../../../../../../../packages/core/src/proposal-drafts/registry'
  )),
  ...(await import(
    '../../../../../../../../../packages/core/src/proposal-drafts/paths'
  )),
}));

import {
  PROPOSAL_DRAFT_TYPE_KEYS,
  type ProposalDraftTypeKey,
} from '../../../../../../../../../packages/core/src/proposal-drafts/types';
import {
  getProposalDraftType,
  proposalDraftResumeHref,
  questDraftResumeHref,
} from '@hypha-platform/core/client';
import { HomeDraftsWidget } from '../home-drafts';

const SPACES = [
  homeSpace(),
  homeSpace({ id: 502, slug: 'hypha-energy', title: 'Hypha Energy' }),
];

function renderWidget({
  slot = 'main',
  chosenSpaces = [],
  onClearSpaces = () => undefined,
}: {
  slot?: HomeWidgetSlot;
  chosenSpaces?: string[];
  onClearSpaces?: () => void;
} = {}) {
  return render(
    <HomeDraftsWidget
      lang="en"
      slot={slot}
      spaces={SPACES}
      chosenSpaces={new Set(chosenSpaces)}
      onClearSpaces={onClearSpaces}
    />,
  );
}

const rows = () => screen.queryAllByTestId('home-draft-row');
const titles = () =>
  screen.queryAllByTestId('home-row-title').map((title) => title.textContent);

/** A proposal draft of a type, with the address the server gives it. */
function proposalDraftOf(
  proposalType: ProposalDraftTypeKey,
  id: number,
  overrides: Partial<MyDraftItem> = {},
) {
  return homeProposalDraft({
    key: `proposal:${id}`,
    id,
    proposalType,
    proposalTypeLabel: getProposalDraftType(proposalType).label,
    resumeUrl: proposalDraftResumeHref('en', 'hypha-energy', proposalType, id),
    ...overrides,
  });
}

describe('HomeDraftsWidget', () => {
  beforeEach(() => resetHomeDrafts());
  afterEach(cleanup);

  it('says what it is in one muted line directly under its title, whatever it holds', () => {
    const line = () => {
      const heading = screen.getByRole('heading', { level: 2 });
      const text = screen.getByText('HomeFeed.draftsSubtitle');
      expect(text.tagName).toBe('P');
      // The line every Home widget has: same element, same small muted text.
      expect(text.className).toBe('text-[12px] text-muted-foreground');
      // In the widget's header, right after the title row; the list is below.
      const header = text.parentElement;
      expect(header?.contains(heading)).toBe(true);
      expect(header?.lastElementChild).toBe(text);
      expect(header?.children).toHaveLength(2);
      expect(header?.parentElement?.firstElementChild).toBe(header);
      return text;
    };
    resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
    renderWidget();
    const text = line();
    expect(
      text.compareDocumentPosition(screen.getByRole('list')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    cleanup();

    // With nothing to list, while the list is read, and when it failed.
    resetHomeDrafts();
    renderWidget();
    line();
    expect(screen.getByTestId('home-drafts-empty')).toBeTruthy();
    cleanup();

    resetHomeDrafts({ drafts: undefined });
    renderWidget();
    line();
    cleanup();

    resetHomeDrafts({ error: new Error('drafts down') });
    renderWidget();
    line();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('is titled My drafts with its count, and reads the drafts in the language of the page', () => {
    resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
    renderWidget();
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('my-drafts');
    expect(heading.textContent).toBe('HomeFeed.myDraftsTitle:{"count":2}');
    expect(
      screen
        .getByTestId('home-widget-my-drafts')
        .getAttribute('aria-labelledby'),
    ).toBe('my-drafts');
    expect(homeDrafts.asked).toEqual(['en']);
  });

  it('lists quest drafts and proposal drafts in one list, in the order the server gave', () => {
    resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
    renderWidget();
    expect(titles()).toEqual(['Pay the hosting invoice', 'Map the watershed']);
    expect(screen.getByRole('list').getAttribute('aria-label')).toBe(
      'HomeFeed.draftsList',
    );
  });

  it('shows the space, the type, when it was last edited and the title on a quest draft', () => {
    resetHomeDrafts({ drafts: [homeQuestDraft()] });
    renderWidget();
    const [row] = rows();
    expect(row?.textContent).toContain('Hypha Platform');
    const tag = within(row!).getByText('HomeFeed.kindQuest');
    // The quest pill of My adventures, in its own colour.
    expect(tag.getAttribute('data-tone')).toBe('quest');
    expect(within(row!).getByTestId('home-draft-updated').textContent).toBe(
      'SpaceQuests.drafts.edited:{"when":"rel:2026-11-15T15:00:00.000Z"}',
    );
    expect(within(row!).getByTestId('home-row-title').textContent).toBe(
      'Map the watershed',
    );
  });

  it('shows the space, the proposal type, when it was last edited and the title on a proposal draft', () => {
    resetHomeDrafts({ drafts: [homeProposalDraft()] });
    renderWidget();
    const [row] = rows();
    expect(row?.textContent).toContain('Hypha Energy');
    const tag = within(row!).getByText('AgreementFlow.labels.expenses');
    expect(tag.getAttribute('data-tone')).toBeNull();
    expect(within(row!).queryByText('HomeFeed.kindQuest')).toBeNull();
    expect(within(row!).getByTestId('home-draft-updated').textContent).toBe(
      'ProposalDrafts.edited:{"when":"rel:2026-11-15T16:00:00.000Z"}',
    );
    expect(within(row!).getByTestId('home-row-title').textContent).toBe(
      'Pay the hosting invoice',
    );
  });

  it('falls back to the untitled wording the space lists use, per kind', () => {
    resetHomeDrafts({
      drafts: [
        homeQuestDraft({ title: '   ' }),
        homeProposalDraft({ title: '' }),
      ],
    });
    renderWidget();
    expect(titles()).toEqual([
      'SpaceQuests.drafts.untitled',
      'ProposalDrafts.untitled',
    ]);
  });

  it('opens a quest draft at the create-quest form of its space, on that draft', () => {
    const draft = homeQuestDraft();
    resetHomeDrafts({ drafts: [draft] });
    renderWidget();
    const [row] = rows();
    expect(row?.tagName).toBe('A');
    // The address the Quests tab of the space gives its CONTINUE link.
    expect(row?.getAttribute('href')).toBe(
      '/en/dho/hypha-platform/quests/new?draft=41',
    );
    expect(row?.getAttribute('href')).toBe(
      questDraftResumeHref('en', draft.spaceSlug, draft.id),
    );
    // As every other Home link row: Home stays where it was.
    expect(row?.getAttribute('target')).toBe('_blank');
    expect(row?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it("opens a proposal draft at its own type's create form, on that draft", () => {
    const draft = homeProposalDraft();
    resetHomeDrafts({ drafts: [draft] });
    renderWidget();
    const [row] = rows();
    expect(row?.tagName).toBe('A');
    // The address the space's Drafts list gives its CONTINUE link.
    expect(row?.getAttribute('href')).toBe(
      '/en/dho/hypha-energy/agreements/create/pay-for-expenses?draft=77',
    );
    expect(row?.getAttribute('href')).toBe(
      proposalDraftResumeHref('en', draft.spaceSlug, 'pay-for-expenses', 77),
    );
    expect(row?.getAttribute('target')).toBe('_blank');
  });

  it('opens every proposal type at its own create form, with its own type label', () => {
    const drafts = PROPOSAL_DRAFT_TYPE_KEYS.map((type, index) =>
      proposalDraftOf(type, 100 + index, { title: type }),
    );
    resetHomeDrafts({ drafts });
    renderWidget();
    // Past the first three rows: the whole list.
    while (screen.queryByTestId('home-load-more')) {
      fireEvent.click(screen.getByTestId('home-load-more'));
    }
    const shown = rows();
    expect(shown).toHaveLength(PROPOSAL_DRAFT_TYPE_KEYS.length);
    PROPOSAL_DRAFT_TYPE_KEYS.forEach((type, index) => {
      const { segment, labelKey } = getProposalDraftType(type);
      const path = segment
        ? `agreements/create/${segment}`
        : 'agreements/create';
      expect(shown[index]?.getAttribute('href')).toBe(
        `/en/dho/hypha-energy/${path}?draft=${100 + index}`,
      );
      expect(
        within(shown[index]!).getByText(`AgreementFlow.${labelKey}`),
      ).toBeTruthy();
    });
  });

  it('is a list of links only: no buttons on a row, and no form of its own', () => {
    resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
    renderWidget();
    const widget = screen.getByTestId('home-widget-my-drafts');
    expect(within(widget).queryAllByRole('button')).toEqual([]);
    expect(widget.querySelector('form, input, textarea')).toBeNull();
    expect(within(widget).getAllByRole('link')).toHaveLength(2);
  });

  it('says there are no drafts in one line, with nothing else', () => {
    renderWidget();
    const empty = screen.getByTestId('home-drafts-empty');
    expect(empty.textContent).toBe('HomeFeed.draftsEmpty');
    expect(empty.querySelectorAll('p')).toHaveLength(1);
    expect(within(empty).queryByRole('button')).toBeNull();
    expect(within(empty).queryByRole('link')).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'HomeFeed.myDraftsTitle:{"count":0}',
    );
    expect(rows()).toEqual([]);
  });

  it('asks the server for every space when no space is chosen', () => {
    resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
    renderWidget();
    expect(homeDrafts.askedSpaces).toEqual([[]]);
    expect(titles()).toHaveLength(2);
  });

  it('asks the server for the drafts of the chosen spaces, in one order whatever the order they were chosen in', () => {
    resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
    renderWidget({ chosenSpaces: ['hypha-platform', 'hypha-energy'] });
    expect(homeDrafts.askedSpaces.at(-1)).toEqual([
      'hypha-energy',
      'hypha-platform',
    ]);
    expect(titles()).toHaveLength(2);
  });

  it('lists only the drafts of the chosen spaces, and offers to clear the filter when none is left', () => {
    resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
    const onClearSpaces = vi.fn();
    const view = renderWidget({ chosenSpaces: ['hypha-platform'] });
    expect(homeDrafts.askedSpaces.at(-1)).toEqual(['hypha-platform']);
    expect(titles()).toEqual(['Map the watershed']);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'HomeFeed.myDraftsTitle:{"count":1}',
    );

    view.unmount();
    renderWidget({ chosenSpaces: ['hypha-tokenomics'], onClearSpaces });
    const empty = screen.getByTestId('home-drafts-empty');
    expect(empty.textContent).toContain('HomeFeed.draftsEmptyFiltered');
    fireEvent.click(
      within(empty).getByRole('button', { name: 'HomeFeed.clearFilter' }),
    );
    expect(onClearSpaces).toHaveBeenCalledTimes(1);
  });

  it('waits for the server before saying a chosen space has no drafts', () => {
    // The list on hand is the one of every space, and nothing in it is in
    // the space just chosen. The space may still have older drafts.
    resetHomeDrafts({ drafts: [homeProposalDraft()], stale: true });
    renderWidget({ chosenSpaces: ['hypha-platform'] });
    expect(
      screen.getByTestId('home-drafts-loading').getAttribute('aria-busy'),
    ).toBe('true');
    expect(screen.queryByTestId('home-drafts-empty')).toBeNull();
    expect(rows()).toEqual([]);
    // No count of a list that is not known yet.
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'HomeFeed.widgetDrafts',
    );
  });

  it('shows no row of another space while the answer to a new filter is on its way', () => {
    resetHomeDrafts({
      drafts: [homeProposalDraft(), homeQuestDraft()],
      stale: true,
    });
    renderWidget({ chosenSpaces: ['hypha-platform'] });
    expect(titles()).toEqual(['Map the watershed']);
    expect(screen.queryByTestId('home-drafts-loading')).toBeNull();
  });

  it('shows a draft of a space the person is no longer in, under the space name it has', () => {
    resetHomeDrafts({
      drafts: [
        homeQuestDraft({ spaceSlug: 'left-space', spaceName: 'Left Space' }),
      ],
    });
    renderWidget();
    expect(rows()[0]?.textContent).toContain('Left Space');
  });

  it('shows three rows and LOAD MORE for the rest', () => {
    resetHomeDrafts({
      drafts: [1, 2, 3, 4, 5].map((id) =>
        homeQuestDraft({ key: `quest:${id}`, id, title: `Draft ${id}` }),
      ),
    });
    renderWidget();
    expect(titles()).toEqual(['Draft 1', 'Draft 2', 'Draft 3']);
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(titles()).toHaveLength(5);
  });

  it('shows rows to wait on while the first read is on its way', () => {
    resetHomeDrafts({ drafts: undefined });
    renderWidget();
    expect(
      screen.getByTestId('home-drafts-loading').getAttribute('aria-busy'),
    ).toBe('true');
    expect(screen.queryByTestId('home-drafts-empty')).toBeNull();
    // No count yet.
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'HomeFeed.widgetDrafts',
    );
  });

  it('offers a retry when the drafts could not be read', () => {
    resetHomeDrafts({ error: new Error('drafts down') });
    renderWidget();
    expect(screen.getByRole('alert').textContent).toContain(
      'HomeFeed.couldNotLoad:{"section":"HomeFeed.sectionDrafts"}',
    );
    expect(screen.queryByTestId('home-drafts-empty')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'HomeFeed.retry' }));
    expect(homeDrafts.refreshed).toBe(1);
  });

  it('lays a row out for the rail as well', () => {
    resetHomeDrafts({ drafts: [homeQuestDraft()] });
    renderWidget({ slot: 'rail' });
    expect(
      screen
        .getByTestId('home-widget-my-drafts')
        .getAttribute('data-home-slot'),
    ).toBe('rail');
    expect(rows()[0]?.getAttribute('href')).toBe(
      '/en/dho/hypha-platform/quests/new?draft=41',
    );
  });
});
