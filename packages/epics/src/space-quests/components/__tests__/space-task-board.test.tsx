// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ useSpaceTaskBoard: vi.fn() }));

vi.mock('../../hooks/use-space-quests', () => ({
  useSpaceTaskBoard: mocks.useSpaceTaskBoard,
}));
vi.mock('../../../common/use-named-space-screen', () => ({
  useSpaceMenuLabel: () => 'Task Board',
}));
vi.mock('../../../people/components/person-avatar', () => ({
  PersonAvatar: ({ userName }: { userName?: string }) => <i>{userName}</i>,
}));
const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import { SpaceTaskBoard } from '../space-task-board';

const ada = { personId: 3, name: 'Ada Lovelace', avatarUrl: null };
const grace = { personId: 4, name: 'Grace Hopper', avatarUrl: null };

const card = (
  id: number,
  slug: string,
  status: string,
  fields: { type?: string; assignees?: Array<typeof ada> } = {},
) => ({
  id,
  questId: 1,
  milestoneId: 5,
  slug,
  title: `Title of ${slug}`,
  status,
  type: 'design',
  assignees: [ada],
  messageCount: 0,
  ...fields,
});

const board = {
  spaceSlug: 'garden',
  lanes: [
    {
      id: 1,
      slug: 'soil',
      name: 'Restore the soil',
      status: 'active',
      milestones: [{ id: 5, order: 1, name: 'Survey' }],
      tasks: [card(1, 'dig', 'todo'), card(2, 'test-ph', 'in_review')],
    },
    {
      id: 2,
      slug: 'water',
      name: 'Bring back water',
      status: 'paused',
      milestones: [],
      tasks: [card(3, 'pump', 'done', { type: 'ops', assignees: [grace] })],
    },
    {
      id: 3,
      slug: 'plan',
      name: 'Plan the season',
      status: 'active',
      milestones: [],
      tasks: [],
    },
  ],
};

const refresh = vi.fn();
const cards = () =>
  screen
    .queryAllByTestId(/^task-board-card-/)
    .map((link) => link.getAttribute('data-testid')?.slice(16));
const open = (search: string) => {
  nav.search = search;
  window.history.replaceState(null, '', `/en/dho/garden/task-board${search}`);
  render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
};
const column = (id: string) => screen.getByTestId(`task-board-column-${id}`);

beforeEach(() => {
  nav.search = '';
  window.history.replaceState(null, '', '/en/dho/garden/task-board');
  mocks.useSpaceTaskBoard.mockReturnValue({
    board,
    error: undefined,
    isLoading: false,
    refresh,
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe('SpaceTaskBoard', () => {
  it('shows a swimlane per quest with its tasks under their status', () => {
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);

    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual(['Restore the soil', 'Bring back water', 'Plan the season']);
    expect(within(column('soil-todo')).getByText('Title of dig')).toBeTruthy();
    expect(within(column('soil-todo')).getByText('M1 · Survey')).toBeTruthy();
    expect(
      within(column('soil-in_review')).getByText('Title of test-ph'),
    ).toBeTruthy();
    expect(
      within(column('water-done')).getByText('Title of pump'),
    ).toBeTruthy();
    expect(within(column('soil-done')).queryAllByRole('link')).toHaveLength(0);
    expect(
      within(column('plan-todo')).getByText('tasks.columnEmpty'),
    ).toBeTruthy();
  });

  it('links a card to its task and a lane to its quest', () => {
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);

    expect(screen.getByTestId('task-board-card-dig').getAttribute('href')).toBe(
      '/en/dho/garden/quests/quest/soil/tasks/dig',
    );
    expect(
      screen
        .getAllByText('taskBoard.openQuest')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/en/dho/garden/quests/quest/soil/tasks',
      '/en/dho/garden/quests/quest/water/tasks',
      '/en/dho/garden/quests/quest/plan/tasks',
    ]);
  });

  it.each([
    ['?assignee=4', ['pump']],
    ['?quest=soil', ['dig', 'test-ph']],
    ['?status=in_review', ['test-ph']],
    ['?type=ops', ['pump']],
    ['?q=TITLE%20of%20d', ['dig']],
    ['?assignee=3&status=todo', ['dig']],
  ])('opens with the filters in the URL: %s', (search, expected) => {
    open(search);
    expect(cards()).toEqual(expected);
  });

  it('filters by a quest whose slug is "all"', () => {
    mocks.useSpaceTaskBoard.mockReturnValue({
      board: {
        ...board,
        lanes: [board.lanes[0], { ...board.lanes[1], slug: 'all' }],
      },
      isLoading: false,
      refresh,
    });
    open('?quest=all');
    expect(cards()).toEqual(['pump']);

    fireEvent.change(screen.getByTestId('task-board-filter-search'), {
      target: { value: 'pump' },
    });
    expect(window.location.search).toBe('?quest=all&q=pump');
  });

  it('drops the lanes and columns a filter empties', () => {
    open('?status=in_review');
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual(['Restore the soil']);
    expect(screen.queryByTestId('task-board-column-soil-todo')).toBeNull();
    expect(column('soil-in_review')).toBeTruthy();
  });

  it('ignores a quest, person or status the board does not offer', () => {
    open('?quest=finished-quest&assignee=99&status=nope&type=nope');
    expect(cards()).toEqual(['dig', 'test-ph', 'pump']);
    expect(screen.getByText('Plan the season')).toBeTruthy();
  });

  it('keeps an empty quest when filtering by that quest alone', () => {
    open('?quest=plan');
    expect(cards()).toEqual([]);
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual(['Plan the season']);
    expect(column('plan-todo')).toBeTruthy();
  });

  it('hides empty quests when a task filter is set', () => {
    open('?status=todo');
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual(['Restore the soil']);
  });

  it('keeps the search in the URL without touching other params', () => {
    open('?layout=focus');
    const search = screen.getByTestId('task-board-filter-search');
    fireEvent.change(search, { target: { value: 'pump' } });

    expect(cards()).toEqual(['pump']);
    expect(window.location.search).toBe('?layout=focus&q=pump');
  });

  it('says when nothing matches and resets every filter', () => {
    open('?assignee=4&type=design');
    expect(cards()).toEqual([]);

    fireEvent.click(screen.getByText('reset'));

    expect(cards()).toEqual(['dig', 'test-ph', 'pump']);
    expect(window.location.search).toBe('');
  });

  it('collapses one lane and leaves the others open', () => {
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);

    fireEvent.click(screen.getByText('Restore the soil'));

    expect(screen.queryByTestId('task-board-card-dig')).toBeNull();
    expect(screen.getByTestId('task-board-card-pump')).toBeTruthy();
  });

  it('explains an empty board', () => {
    mocks.useSpaceTaskBoard.mockReturnValue({
      board: { spaceSlug: 'garden', lanes: [] },
      isLoading: false,
      refresh,
    });
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
    expect(screen.getByText('taskBoard.emptyTitle')).toBeTruthy();
  });

  it('shows the board skeleton while tasks load', () => {
    mocks.useSpaceTaskBoard.mockReturnValue({
      board: undefined,
      isLoading: true,
      refresh,
    });
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
    expect(screen.getByTestId('task-board-skeleton')).toBeTruthy();
    expect(screen.queryByText('taskBoard.loading')).toBeNull();
  });

  it('offers a retry when the tasks cannot be loaded', () => {
    mocks.useSpaceTaskBoard.mockReturnValue({
      board: undefined,
      error: new Error('down'),
      isLoading: false,
      refresh,
    });
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
    fireEvent.click(screen.getByText('error.retry'));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('taskBoard.emptyTitle')).toBeNull();
  });
});
