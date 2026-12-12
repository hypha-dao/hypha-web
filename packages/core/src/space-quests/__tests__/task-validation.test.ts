import { describe, expect, it } from 'vitest';
import {
  hasDuplicateChecklistItemIds,
  schemaCreateQuestTask,
  schemaPatchQuestTask,
} from '../validation';

describe('hasDuplicateChecklistItemIds', () => {
  it('is false when ids are unique or omitted', () => {
    expect(hasDuplicateChecklistItemIds([])).toBe(false);
    expect(hasDuplicateChecklistItemIds([{ text: 'A' }])).toBe(false);
    expect(
      hasDuplicateChecklistItemIds([
        { id: 1, text: 'A' },
        { id: 2, text: 'B' },
        { text: 'C' },
      ]),
    ).toBe(false);
  });

  it('is true when the same id appears twice', () => {
    expect(
      hasDuplicateChecklistItemIds([
        { id: 7, text: 'A' },
        { id: 7, text: 'B' },
      ]),
    ).toBe(true);
  });
});

describe('quest task checklist schemas', () => {
  it('rejects duplicate checklist ids on create and patch', () => {
    const create = schemaCreateQuestTask.safeParse({
      title: 'Write the brief',
      milestoneId: 1,
      checklist: [
        { id: 3, text: 'Outline' },
        { id: 3, text: 'Draft' },
      ],
    });
    expect(create.success).toBe(false);

    const patch = schemaPatchQuestTask.safeParse({
      checklist: [
        { id: 3, text: 'Outline' },
        { id: 3, text: 'Draft' },
      ],
    });
    expect(patch.success).toBe(false);
  });

  it('accepts unique checklist ids', () => {
    expect(
      schemaPatchQuestTask.safeParse({
        checklist: [
          { id: 3, text: 'Outline' },
          { id: 4, text: 'Draft' },
        ],
      }).success,
    ).toBe(true);
  });
});
