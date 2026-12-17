import { describe, expect, it } from 'vitest';
import type { QuestTaskRecord } from '@hypha-platform/core/client';
import {
  EMPTY_QUEST_TASK_FILTERS,
  applyQuestTaskBoardFilterPatch,
  filterQuestTasks,
  joinQuestHref,
  parseQuestTaskBoardFilters,
  questTaskBoardQueryString,
  questTasksHref,
  replaceQuestTaskBoardFiltersInHref,
} from '../quest-task-filters';

function task(
  partial: Partial<QuestTaskRecord> &
    Pick<QuestTaskRecord, 'id' | 'slug' | 'title'>,
): QuestTaskRecord {
  return {
    questId: 1,
    milestoneId: 1,
    description: '',
    status: 'todo',
    type: 'engineering',
    assigneeIds: [],
    assignees: [],
    checklist: [],
    activity: [],
    createdByPersonId: null,
    createdByName: null,
    createdByAvatarUrl: null,
    chatRoomId: null,
    messageCount: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...partial,
  };
}

describe('quest task board filters', () => {
  it('round-trips query params and ignores All defaults', () => {
    expect(questTaskBoardQueryString(EMPTY_QUEST_TASK_FILTERS)).toBe('');
    expect(
      questTaskBoardQueryString({
        milestone: '12',
        assignee: '4',
        type: 'design',
        q: ' brief ',
      }),
    ).toBe('?milestone=12&assignee=4&type=design&q=brief');
    expect(
      parseQuestTaskBoardFilters(
        new URLSearchParams('milestone=12&assignee=4&type=design&q=brief'),
      ),
    ).toEqual({
      milestone: '12',
      assignee: '4',
      type: 'design',
      q: 'brief',
    });
  });

  it('filters by milestone, assignee, type, and title', () => {
    const tasks = [
      task({
        id: 1,
        slug: 'write-brief',
        title: 'Write the brief',
        milestoneId: 1,
        type: 'content',
        assigneeIds: [7],
        status: 'done',
      }),
      task({
        id: 2,
        slug: 'build-api',
        title: 'Build the API',
        milestoneId: 2,
        type: 'engineering',
        assigneeIds: [8],
        status: 'todo',
      }),
    ];
    expect(
      filterQuestTasks(tasks, {
        ...EMPTY_QUEST_TASK_FILTERS,
        milestone: '1',
      }).map((item) => item.slug),
    ).toEqual(['write-brief']);
    expect(
      filterQuestTasks(tasks, {
        ...EMPTY_QUEST_TASK_FILTERS,
        assignee: '8',
      }).map((item) => item.slug),
    ).toEqual(['build-api']);
    expect(
      filterQuestTasks(tasks, {
        ...EMPTY_QUEST_TASK_FILTERS,
        type: 'content',
      }).map((item) => item.slug),
    ).toEqual(['write-brief']);
    expect(
      filterQuestTasks(tasks, {
        ...EMPTY_QUEST_TASK_FILTERS,
        q: 'API',
      }).map((item) => item.slug),
    ).toEqual(['build-api']);
  });

  it('appends task paths before existing query params', () => {
    expect(
      joinQuestHref(
        '/embed/space-one/en/quests/quest/q1?client=client-one',
        '/tasks',
      ),
    ).toBe('/embed/space-one/en/quests/quest/q1/tasks?client=client-one');
    expect(
      joinQuestHref(
        '/embed/space-one/en/quests/quest/q1?client=client-one',
        '/write-brief',
        '?q=brief',
      ),
    ).toBe(
      '/embed/space-one/en/quests/quest/q1/write-brief?client=client-one&q=brief',
    );
  });

  it('builds a tasks href from a list embed URL', () => {
    expect(
      questTasksHref('q1', '/en/dho/space-one/quests/quest/q1', {
        list: '/embed/space-one/en/quests?client=client-one',
        quest: '/embed/space-one/en/quests?client=client-one',
      }),
    ).toBe('/embed/space-one/en/quests/quest/q1/tasks?client=client-one');
  });

  it('keeps earlier filters across back-to-back URL updates', () => {
    const tasksHref =
      '/en/dho/space-one/quests/quest/q1/tasks?client=client-one';
    let pending = { ...EMPTY_QUEST_TASK_FILTERS };
    let live = '?client=client-one';

    pending = applyQuestTaskBoardFilterPatch(pending, { assignee: '4' });
    const afterAssignee = replaceQuestTaskBoardFiltersInHref(
      tasksHref,
      pending,
      live,
    );
    expect(afterAssignee).toBe(
      '/en/dho/space-one/quests/quest/q1/tasks?client=client-one&assignee=4',
    );
    live = afterAssignee.slice(afterAssignee.indexOf('?'));

    pending = applyQuestTaskBoardFilterPatch(pending, { type: 'design' });
    const afterType = replaceQuestTaskBoardFiltersInHref(
      tasksHref,
      pending,
      live,
    );
    expect(afterType).toContain('client=client-one');
    expect(afterType).toContain('assignee=4');
    expect(afterType).toContain('type=design');
  });

  it('uses an explicit tasks href and keeps its query string', () => {
    expect(
      questTasksHref('q1', '/en/dho/space-one/quests/quest/q1', {
        list: '/embed/space-one/en/quests?client=client-one',
        quest: '/embed/space-one/en/quests?client=client-one',
        tasks: '/embed/space-one/en/quests/quest/q1/tasks?client=client-one',
      }),
    ).toBe('/embed/space-one/en/quests/quest/q1/tasks?client=client-one');
  });
});
