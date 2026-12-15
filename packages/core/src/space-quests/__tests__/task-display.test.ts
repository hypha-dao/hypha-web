import { describe, expect, it } from 'vitest';
import {
  distinctQuestTaskAssignees,
  questTaskCounts,
  questTaskProgressPercent,
} from '../task-display';

describe('quest task display', () => {
  it('counts done tasks once for every surface', () => {
    expect(
      questTaskCounts([
        { status: 'todo' },
        { status: 'done' },
        { status: 'in_review' },
        { status: 'done' },
      ]),
    ).toEqual({ total: 4, done: 2 });
    expect(questTaskProgressPercent(2, 4)).toBe(50);
    expect(questTaskProgressPercent(0, 0)).toBe(0);
  });

  it('lists each assignee once for On tasks', () => {
    expect(
      distinctQuestTaskAssignees([
        {
          assignees: [
            { personId: 1, name: 'Ada' },
            { personId: 2, name: 'Grace' },
          ],
        },
        {
          assignees: [
            { personId: 2, name: 'Grace' },
            { personId: 3, name: 'Alan' },
          ],
        },
      ]).map((person) => person.personId),
    ).toEqual([1, 2, 3]);
  });
});
