// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import {
  memberHomeAdventures,
  type MemberHomeMilestone,
  type MemberHomeQuest,
  type MemberHomeTask,
} from '@hypha-platform/core/member-home-feed';

import {
  FIXED_NOW,
  MockLink,
  homeMilestone,
  homeQuest,
  homeTask,
  translate,
} from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useLocale: () => 'en',
  useFormatter: () => ({
    relativeTime: () => '12m ago',
    dateTime: () => '5 Nov',
  }),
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
vi.mock('@hypha-platform/core/client', () => ({
  spaceQuestDetailHref: (
    lang: string,
    space: string,
    quest: string,
    ...rest: string[]
  ) => [`/${lang}/dho/${space}/quests/quest/${quest}`, ...rest].join('/'),
}));

import { HomeAdventuresWidget } from '../home-adventures';

type Props = {
  quests?: MemberHomeQuest[];
  milestones?: MemberHomeMilestone[];
  tasks?: MemberHomeTask[];
  failed?: Partial<{ quests: boolean; milestones: boolean; tasks: boolean }>;
  spaceFiltered?: boolean;
  slot?: HomeWidgetSlot;
  onClearSpaces?: () => void;
  onRetry?: () => void;
};

function widget({
  quests = [homeQuest()],
  milestones = [homeMilestone()],
  tasks = [homeTask()],
  failed = {},
  spaceFiltered = false,
  slot = 'main',
  onClearSpaces = () => undefined,
  onRetry = () => undefined,
}: Props = {}) {
  return (
    <HomeAdventuresWidget
      lang="en"
      slot={slot}
      adventures={memberHomeAdventures({ quests, milestones, tasks })}
      failed={{ quests: false, milestones: false, tasks: false, ...failed }}
      spaceFiltered={spaceFiltered}
      onClearSpaces={onClearSpaces}
      onRetry={onRetry}
    />
  );
}

const ROWS =
  '[data-testid="home-quest-row"], [data-testid="home-milestone-row"], [data-testid="home-task-row"]';

const rowKinds = () =>
  Array.from(document.querySelectorAll(ROWS)).map((row) =>
    row.getAttribute('data-testid'),
  );

const tab = (key: string) =>
  screen.getByTestId(`home-adventures-filter-${key}`);

/** Which filter is on: the value the tabs hold. */
const chosen = () =>
  screen
    .getByTestId('home-adventures-filter')
    .parentElement?.getAttribute('data-value');

const follows = (earlier: Element, later: Element) =>
  Boolean(
    earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

describe('HomeAdventuresWidget filters', () => {
  afterEach(cleanup);

  it('has All, Quest, Milestone and Task, each with its count, directly under the header', () => {
    render(
      widget({
        tasks: [homeTask(), homeTask({ id: 602, slug: 'second' })],
      }),
    );
    const tabs = screen.getByTestId('home-adventures-filter');
    expect(tabs.getAttribute('role')).toBe('tablist');
    expect(tabs.getAttribute('aria-label')).toBe('adventuresFilterLabel');
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((item) => item.textContent),
    ).toEqual([
      'filterAll(4)',
      'kindQuest(1)',
      'kindMilestone(1)',
      'kindTask(2)',
    ]);
    // Everything to begin with.
    expect(chosen()).toBe('all');
    expect(rowKinds()).toHaveLength(3);

    // Under the title and its one line, above the list: nothing in between.
    const section = screen.getByTestId('home-widget-my-adventures');
    const [header, filters] = Array.from(section.children);
    expect(header?.textContent).toContain('adventuresSubtitle');
    expect(
      within(header as HTMLElement).getByRole('heading', { level: 2 }),
    ).toBeTruthy();
    expect(filters?.contains(tabs)).toBe(true);
    expect(follows(tabs, screen.getByRole('list'))).toBe(true);
  });

  it('shows one kind at a time, and everything again under All', () => {
    render(
      widget({
        quests: [homeQuest({ targetDate: null, milestones: [] })],
        tasks: [
          homeTask(),
          homeTask({ id: 602, slug: 'second', title: 'Second task' }),
        ],
      }),
    );
    fireEvent.click(tab('quest'));
    expect(chosen()).toBe('quest');
    expect(rowKinds()).toEqual(['home-quest-row']);

    fireEvent.click(tab('milestone'));
    expect(chosen()).toBe('milestone');
    expect(rowKinds()).toEqual(['home-milestone-row']);

    fireEvent.click(tab('task'));
    expect(chosen()).toBe('task');
    expect(rowKinds()).toEqual(['home-task-row', 'home-task-row']);

    // Pressing the chosen filter again keeps it: it is a choice, not a toggle.
    fireEvent.click(tab('task'));
    expect(chosen()).toBe('task');
    expect(rowKinds()).toEqual(['home-task-row', 'home-task-row']);

    fireEvent.click(tab('all'));
    expect(chosen()).toBe('all');
    // Four items again, the first page of them: more than one kind.
    expect(tab('all').textContent).toBe('filterAll(4)');
    expect(rowKinds()).toHaveLength(3);
    expect(new Set(rowKinds()).size).toBeGreaterThan(1);
  });

  it('lists under a filter the rows that carry the tag of that kind, in its colour', () => {
    render(widget());
    for (const kind of ['quest', 'milestone', 'task'] as const) {
      fireEvent.click(tab(kind));
      const rows = Array.from(document.querySelectorAll(ROWS));
      expect(rows).toHaveLength(1);
      const tag = rows[0]?.querySelector('[data-tone]');
      expect(tag?.getAttribute('data-tone')).toBe(kind);
      // The filter is named as the tag is.
      expect(tab(kind).textContent).toBe(`${tag?.textContent}(1)`);
    }
  });

  it('keeps the order of the whole list inside a kind', () => {
    render(
      widget({
        quests: [],
        milestones: [],
        tasks: [
          homeTask({
            id: 1,
            slug: 'late',
            title: 'Late',
            milestoneDueDate: '2026-12-20',
          }),
          homeTask({
            id: 2,
            slug: 'none',
            title: 'Undated',
            milestoneDueDate: null,
          }),
          homeTask({
            id: 3,
            slug: 'soon',
            title: 'Soon',
            milestoneDueDate: '2026-11-18',
          }),
        ],
      }),
    );
    fireEvent.click(tab('task'));
    expect(
      screen.getAllByTestId('home-row-title').map((title) => title.textContent),
    ).toEqual(['Soon', 'Late', 'Undated']);
  });

  it('counts everything in the title, whatever the filter', () => {
    render(widget());
    fireEvent.click(tab('task'));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'myAdventuresTitle:{"count":3}',
    );
    expect(tab('all').textContent).toBe('filterAll(3)');
  });

  it('says so when a kind has nothing, and keeps the filters', () => {
    render(widget({ quests: [], milestones: [], tasks: [homeTask()] }));
    expect(tab('quest').textContent).toBe('kindQuest(0)');

    fireEvent.click(tab('quest'));
    let empty = screen.getByTestId('home-adventures-empty');
    expect(empty.textContent).toBe('adventuresQuestsEmpty');
    expect(rowKinds()).toEqual([]);
    expect(screen.queryByRole('list')).toBeNull();
    // Browse quests belongs to the empty widget, not to an empty filter.
    expect(screen.queryByTestId('home-coming-soon')).toBeNull();
    expect(within(empty).queryByRole('button')).toBeNull();

    fireEvent.click(tab('milestone'));
    empty = screen.getByTestId('home-adventures-empty');
    expect(empty.textContent).toBe('milestonesResponsibleEmpty');

    // The filters are still there to go back with.
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    fireEvent.click(tab('task'));
    expect(screen.queryByTestId('home-adventures-empty')).toBeNull();
    expect(rowKinds()).toEqual(['home-task-row']);
  });

  it('names tasks when there are none under Task', () => {
    render(widget({ tasks: [] }));
    fireEvent.click(tab('task'));
    expect(screen.getByTestId('home-adventures-empty').textContent).toBe(
      'tasksAssignedEmpty',
    );
  });

  it('keeps the empty widget as it was, with the filters above it', () => {
    render(widget({ quests: [], milestones: [], tasks: [] }));
    expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual([
      'filterAll(0)',
      'kindQuest(0)',
      'kindMilestone(0)',
      'kindTask(0)',
    ]);
    const empty = screen.getByTestId('home-adventures-empty');
    expect(empty.textContent).toContain('adventuresEmpty');
    expect(within(empty).getByTestId('home-coming-soon').textContent).toBe(
      'browseQuestsComingSoon',
    );
  });

  it('offers to clear the space filter when it leaves a kind with nothing', () => {
    const onClearSpaces = vi.fn();
    render(widget({ milestones: [], spaceFiltered: true, onClearSpaces }));
    fireEvent.click(tab('milestone'));
    const empty = screen.getByTestId('home-adventures-empty');
    expect(empty.textContent).toContain('adventuresEmptyFiltered');
    expect(screen.queryByTestId('home-coming-soon')).toBeNull();
    fireEvent.click(within(empty).getByRole('button', { name: 'clearFilter' }));
    expect(onClearSpaces).toHaveBeenCalledTimes(1);
  });

  it('shows no count for a part that failed, and its retry under All and its own filter only', () => {
    const onRetry = vi.fn();
    render(
      widget({ quests: [], tasks: [], failed: { quests: true }, onRetry }),
    );
    // How many quests there are is not known: no number, and not a 0.
    expect(tab('quest').textContent).toBe('kindQuest');
    expect(tab('task').textContent).toBe('kindTask(0)');
    expect(screen.getByRole('alert').textContent).toContain(
      'couldNotLoad:{"section":"sectionQuests"}',
    );
    expect(rowKinds()).toEqual(['home-milestone-row']);

    fireEvent.click(tab('quest'));
    expect(screen.getByRole('alert').textContent).toContain(
      'couldNotLoad:{"section":"sectionQuests"}',
    );
    // Not "no quests": they could not be read.
    expect(screen.queryByTestId('home-adventures-empty')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    fireEvent.click(tab('milestone'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(rowKinds()).toEqual(['home-milestone-row']);

    fireEvent.click(tab('task'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('home-adventures-empty').textContent).toBe(
      'tasksAssignedEmpty',
    );
  });

  it('starts a filter at the first rows again after Load more', () => {
    const tasks = [1, 2, 3, 4, 5].map((id) =>
      homeTask({ id, slug: `task-${id}`, title: `Task ${id}` }),
    );
    render(widget({ quests: [], milestones: [], tasks }));
    expect(rowKinds()).toHaveLength(3);
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(rowKinds()).toHaveLength(5);
    fireEvent.click(tab('task'));
    expect(rowKinds()).toHaveLength(3);
  });

  it('has the same filters in the rail', () => {
    render(widget({ slot: 'rail' }));
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    fireEvent.click(tab('quest'));
    expect(rowKinds()).toEqual(['home-quest-row']);
  });
});
