import { describe, expect, it } from 'vitest';
import type { Person } from '@hypha-platform/core/client';
import {
  questAssigneeRosterFromPeople,
  questSpaceMembersPageUrl,
} from '../use-space-quests';

function person(over: Partial<Person> & { id: number; name: string }): Person {
  return {
    slug: over.slug ?? `person-${over.id}`,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...over,
  } as Person;
}

describe('questSpaceMembersPageUrl', () => {
  it('omits includeDelegates for default member pickers', () => {
    expect(questSpaceMembersPageUrl('qa-tasks', 1, 100)).toBe(
      '/api/v1/spaces/qa-tasks/members?page=1&pageSize=100',
    );
  });

  it('asks the members API for space delegates only when requested', () => {
    expect(questSpaceMembersPageUrl('qa-tasks', 2, 100, true)).toBe(
      '/api/v1/spaces/qa-tasks/members?page=2&pageSize=100&includeDelegates=true',
    );
  });
});

describe('questAssigneeRosterFromPeople', () => {
  it('includes a delegate-only person and dedupes overlapping members', () => {
    const member = person({ id: 11, name: 'Ada' });
    const delegate = person({ id: 22, name: 'Grace' });
    const roster = questAssigneeRosterFromPeople([member, member, delegate]);

    expect(roster.map((entry) => entry.personId)).toEqual([11, 22]);
    expect(roster.map((entry) => entry.name)).toEqual(['Ada', 'Grace']);
  });
});
