// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  useSpaceTaskBoard: vi.fn(),
  useMe: vi.fn(),
  useIsMobile: vi.fn(() => false),
  push: vi.fn(),
  patchQuestTaskRequest: vi.fn(),
  patchSpaceQuestRequest: vi.fn(),
}));

vi.mock('../../hooks/use-space-quests', () => ({
  useSpaceTaskBoard: mocks.useSpaceTaskBoard,
  patchQuestTaskRequest: (...args: unknown[]) =>
    mocks.patchQuestTaskRequest(...args),
  patchSpaceQuestRequest: (...args: unknown[]) =>
    mocks.patchSpaceQuestRequest(...args),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ getAccessToken: async () => 'token' }),
}));
vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  return { ...actual, useMe: mocks.useMe };
});
vi.mock('@hypha-platform/ui', async () => {
  const actual = await vi.importActual<typeof import('@hypha-platform/ui')>(
    '@hypha-platform/ui',
  );
  return { ...actual, useIsMobile: mocks.useIsMobile };
});
vi.mock('../../../common/use-named-space-screen', () => ({
  useSpaceMenuLabel: () => 'Task Board',
}));
vi.mock('../../../people/components/person-avatar', () => ({
  PersonAvatar: ({ userName }: { userName?: string }) => <i>{userName}</i>,
}));
const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { date?: string }) =>
    values?.date ? `${key}:${values.date}` : key,
  useLocale: () => 'en',
}));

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

const milestone = (
  id: number,
  questId: number,
  fields: {
    order?: number;
    name?: string;
    status?: string;
    dueDate?: string | null;
    ownerPersonId?: number | null;
    ownerName?: string | null;
  } = {},
) => ({
  id,
  questId,
  order: fields.order ?? id,
  name: fields.name ?? `Milestone ${id}`,
  dueDate: fields.dueDate ?? null,
  status: fields.status ?? 'not_started',
  ownerPersonId: fields.ownerPersonId ?? null,
  ownerName: fields.ownerName ?? null,
});

const board = {
  spaceSlug: 'garden',
  lanes: [
    {
      id: 1,
      slug: 'soil',
      name: 'Restore the soil',
      status: 'active',
      questStatus: 'active',
      leadPersonId: 3,
      leadName: 'Ada Lovelace',
      members: [{ personId: 3 }, { personId: 4 }],
      milestones: [
        milestone(5, 1, {
          order: 1,
          name: 'Survey',
          status: 'done',
          dueDate: '2026-11-01',
        }),
        milestone(6, 1, {
          order: 2,
          name: 'Planting',
          status: 'in_progress',
          ownerPersonId: 3,
          ownerName: 'Ada Lovelace',
        }),
      ],
      tasks: [card(1, 'dig', 'todo'), card(2, 'test-ph', 'in_review')],
    },
    {
      id: 2,
      slug: 'water',
      name: 'Bring back water',
      status: 'paused',
      questStatus: 'paused',
      leadPersonId: 3,
      leadName: 'Ada Lovelace',
      members: [{ personId: 3 }],
      milestones: [],
      tasks: [card(3, 'pump', 'done', { type: 'ops', assignees: [grace] })],
    },
    {
      id: 3,
      slug: 'plan',
      name: 'Plan the season',
      status: 'active',
      questStatus: 'active',
      leadPersonId: null,
      leadName: '',
      members: [],
      milestones: [
        milestone(9, 3, { order: 1, name: 'Outline', status: 'not_started' }),
      ],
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
const columnStack = (id: string) => {
  const stack = column(id).querySelector('[data-pipeline-card-stack]');
  if (!stack) throw new Error(`missing card stack for ${id}`);
  return stack;
};

function dragEvent(extra: Record<string, unknown> = {}) {
  const store = new Map<string, string>();
  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    dataTransfer: {
      setData: (type: string, value: string) => {
        store.set(type, value);
      },
      getData: (type: string) => store.get(type) ?? '',
      effectAllowed: 'none',
      dropEffect: 'none',
    },
    ...extra,
  };
}

async function dragCardToColumn(card: HTMLElement, columnId: string) {
  await act(async () => {
    fireEvent.dragStart(card, dragEvent());
  });
  await act(async () => {
    fireEvent.drop(columnStack(columnId), dragEvent());
  });
}

beforeEach(() => {
  nav.search = '';
  window.history.replaceState(null, '', '/en/dho/garden/task-board');
  mocks.useMe.mockReturnValue({
    person: { id: 3, name: 'Ada', surname: 'Lovelace' },
  });
  mocks.useIsMobile.mockReturnValue(false);
  mocks.push.mockReset();
  mocks.patchQuestTaskRequest.mockReset();
  mocks.patchSpaceQuestRequest.mockReset();
  mocks.patchQuestTaskRequest.mockResolvedValue({});
  mocks.patchSpaceQuestRequest.mockResolvedValue({});
  refresh.mockReset();
  refresh.mockImplementation(async (next?: unknown) => {
    if (next && typeof next === 'object' && 'lanes' in (next as object)) {
      mocks.useSpaceTaskBoard.mockReturnValue({
        board: next,
        error: undefined,
        isLoading: false,
        refresh,
      });
    }
  });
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
    expect(within(column('soil-done')).getByText('Survey')).toBeTruthy();
    expect(
      within(column('soil-in_progress')).getByText('Planting'),
    ).toBeTruthy();
    expect(within(column('plan-todo')).getByText('Outline')).toBeTruthy();
  });

  it('opens a task page and a milestone on the quest Overview', () => {
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);

    expect(
      screen.getByTestId('task-board-card-dig').getAttribute('data-href'),
    ).toBe('/en/dho/garden/quests/quest/soil/tasks/dig');
    expect(
      screen.getByTestId('task-board-milestone-6').getAttribute('data-href'),
    ).toBe('/en/dho/garden/quests/quest/soil');
    fireEvent.click(screen.getByTestId('task-board-milestone-6'));
    expect(mocks.push).toHaveBeenCalledWith('/en/dho/garden/quests/quest/soil');
    expect(
      screen
        .getAllByText('taskBoard.openQuest')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/en/dho/garden/quests/quest/soil',
      '/en/dho/garden/quests/quest/water',
      '/en/dho/garden/quests/quest/plan',
    ]);
  });

  it('makes cards draggable only for quest members who can edit', () => {
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
    expect(
      screen.getByTestId('task-board-card-dig').getAttribute('draggable'),
    ).toBe('true');
    expect(
      screen.getByTestId('task-board-milestone-6').getAttribute('draggable'),
    ).toBe('true');
    // Plan has no members, so its milestone stays non-draggable.
    expect(
      screen.getByTestId('task-board-milestone-9').getAttribute('draggable'),
    ).toBe('false');

    cleanup();
    mocks.useMe.mockReturnValue({ person: { id: 99, name: 'Outsider' } });
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
    expect(
      screen.getByTestId('task-board-card-dig').getAttribute('draggable'),
    ).toBe('false');
  });

  it('ignores a cross-quest drop when both quests share a task slug', async () => {
    const shared = {
      ...board,
      lanes: [
        {
          ...board.lanes[0],
          tasks: [card(1, 'review', 'todo'), card(2, 'test-ph', 'in_review')],
        },
        {
          ...board.lanes[1],
          questStatus: 'active',
          status: 'active',
          members: [{ personId: 3 }],
          tasks: [
            card(30, 'review', 'todo', { type: 'ops', assignees: [ada] }),
          ],
        },
      ],
    };
    mocks.useSpaceTaskBoard.mockReturnValue({
      board: shared,
      error: undefined,
      isLoading: false,
      refresh,
    });
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);

    await dragCardToColumn(
      within(column('soil-todo')).getByTestId('task-board-card-review'),
      'water-in_progress',
    );

    expect(mocks.patchQuestTaskRequest).not.toHaveBeenCalled();
  });

  it('moves the filtered card in its own lane, not a same-slug card elsewhere', async () => {
    const filtered = {
      ...board,
      lanes: [
        {
          ...board.lanes[0],
          tasks: [card(1, 'review', 'todo'), card(2, 'test-ph', 'in_review')],
        },
        {
          ...board.lanes[1],
          questStatus: 'active',
          status: 'active',
          members: [{ personId: 3 }],
          tasks: [
            card(30, 'review', 'todo', { type: 'ops', assignees: [ada] }),
          ],
        },
      ],
    };
    mocks.useSpaceTaskBoard.mockReturnValue({
      board: filtered,
      error: undefined,
      isLoading: false,
      refresh,
    });
    open('?quest=soil&q=review');
    await dragCardToColumn(
      within(column('soil-todo')).getByTestId('task-board-card-review'),
      'soil-in_progress',
    );

    await vi.waitFor(() => {
      expect(mocks.patchQuestTaskRequest).toHaveBeenCalledTimes(1);
    });
    expect(mocks.patchQuestTaskRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        questSlug: 'soil',
        taskSlug: 'review',
        patch: { status: 'in_progress' },
      }),
    );
  });

  it('sends a status-only milestone patch instead of rewriting the list', async () => {
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
    await dragCardToColumn(
      screen.getByTestId('task-board-milestone-6'),
      'soil-done',
    );

    await vi.waitFor(() => {
      expect(mocks.patchSpaceQuestRequest).toHaveBeenCalledTimes(1);
    });
    expect(mocks.patchSpaceQuestRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        questSlug: 'soil',
        patch: {
          milestoneStatusChange: { id: 6, status: 'done' },
        },
      }),
    );
  });

  it('locks a second move while the first save is in flight, then allows another after failure', async () => {
    let rejectFirst!: (error: Error) => void;
    const first = new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    });
    mocks.patchQuestTaskRequest.mockImplementationOnce(() => first);

    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
    await dragCardToColumn(
      screen.getByTestId('task-board-card-dig'),
      'soil-in_progress',
    );

    await vi.waitFor(() => {
      expect(mocks.patchQuestTaskRequest).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByTestId('task-board-card-dig').getAttribute('draggable'),
    ).toBe('false');

    await dragCardToColumn(
      screen.getByTestId('task-board-card-test-ph'),
      'soil-done',
    );
    expect(mocks.patchQuestTaskRequest).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectFirst(new Error('save failed'));
    });
    await vi.waitFor(() => {
      expect(
        screen.getByTestId('task-board-card-dig').getAttribute('draggable'),
      ).toBe('true');
    });
    expect(
      within(column('soil-todo')).getByTestId('task-board-card-dig'),
    ).toBeTruthy();

    await dragCardToColumn(
      screen.getByTestId('task-board-card-test-ph'),
      'soil-done',
    );
    await vi.waitFor(() => {
      expect(mocks.patchQuestTaskRequest).toHaveBeenCalledTimes(2);
    });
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

  it('keeps a quest that only has milestones when filtering by that quest', () => {
    open('?quest=plan');
    expect(cards()).toEqual([]);
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual(['Plan the season']);
    expect(within(column('plan-todo')).getByText('Outline')).toBeTruthy();
  });

  it('shows only milestones when the kind filter is milestones', () => {
    open('?kind=milestones');
    expect(cards()).toEqual([]);
    expect(screen.getByTestId('task-board-milestone-5')).toBeTruthy();
    expect(screen.getByTestId('task-board-milestone-6')).toBeTruthy();
    expect(screen.getByTestId('task-board-milestone-9')).toBeTruthy();
    expect(screen.queryByTestId('task-board-card-dig')).toBeNull();
  });

  it('shows only tasks when the kind filter is tasks', () => {
    open('?kind=tasks');
    expect(cards()).toEqual(['dig', 'test-ph', 'pump']);
    expect(screen.queryByTestId('task-board-milestone-5')).toBeNull();
    expect(screen.queryByText('Outline')).toBeNull();
    // Filtered-out milestones must still label task cards.
    expect(within(column('soil-todo')).getByText('M1 · Survey')).toBeTruthy();
  });

  it('keeps task milestone labels when a status filter excludes that milestone', () => {
    open('?status=todo');
    expect(screen.queryByTestId('task-board-milestone-5')).toBeNull();
    expect(within(column('soil-todo')).getByText('Title of dig')).toBeTruthy();
    expect(within(column('soil-todo')).getByText('M1 · Survey')).toBeTruthy();
  });

  it('keeps horizontal scroll on the status row so all columns stay reachable', () => {
    render(<SpaceTaskBoard lang="en" spaceSlug="garden" />);
    const row = screen.getByTestId('task-board-status-row-soil');
    expect(row.className).toMatch(/\bmd:overflow-x-auto\b/);
    expect(row.className).toMatch(/\bmd:overflow-y-hidden\b/);
    expect(row.className).not.toMatch(/\bmd:overflow-hidden\b/);
  });

  it('hides lanes without matching cards when a status filter is set', () => {
    open('?status=todo');
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual(['Restore the soil', 'Plan the season']);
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
