import { describe, expect, it } from 'vitest';
import type { QuestTaskRecord } from '@hypha-platform/core/client';
import {
  EMPTY_QUEST_TASK_FILTERS,
  filterQuestTasks,
  parseQuestTaskBoardFilters,
  questTaskBoardQueryString,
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
});
