// @vitest-environment jsdom

import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuestTaskRecord } from '@hypha-platform/core/client';
import { QuestTaskDetail } from '../quest-task-detail';

vi.mock('next/image', () => ({
  default: (props: { alt?: string; src?: string }) => (
    <img alt={props.alt ?? ''} src={props.src} />
  ),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => {
    const labels: Record<string, string> = {
      title: 'Quests',
      'tasks.backToBoard': 'BACK TO BOARD',
      'tasks.tab': 'TASKS',
      'tasks.checklist': 'CHECKLIST',
      'tasks.of': 'of',
      'tasks.addItem': 'ADD ITEM',
      'tasks.saveFailed': 'Could not save. Try again.',
      'tasks.status.label': 'STATUS',
      'tasks.status.todo': 'To do',
      'tasks.milestone': 'Milestone',
      'tasks.type.label': 'TYPE',
      'tasks.type.engineering': 'Engineering',
      'tasks.assignees': 'ASSIGNEES',
      'tasks.activity': 'ACTIVITY',
      'tasks.questLabel': 'Quest',
      'tasks.createdByOn': 'Created by {name} on {date}.',
      'tasks.updatedRelative': 'Updated {when}.',
      'tasks.createdLine': 'Created {date} by {name}',
      'tasks.updatedLine': 'Updated {when}',
      'tasks.someone': 'someone',
      'tasks.description': 'DESCRIPTION',
    };
    return labels[key] ?? key;
  },
}));

afterEach(() => {
  cleanup();
});

function taskFixture(partial: Partial<QuestTaskRecord> = {}): QuestTaskRecord {
  return {
    id: 9,
    questId: 1,
    milestoneId: 1,
    slug: 'write-brief',
    title: 'Write brief',
    description: '',
    status: 'todo',
    type: 'engineering',
    assigneeIds: [],
    assignees: [],
    checklist: [
      { id: 1, text: 'Item A', done: false, order: 1 },
      { id: 2, text: 'Item B', done: false, order: 2 },
    ],
    activity: [],
    createdByPersonId: null,
    createdByName: 'Ada',
    createdByAvatarUrl: null,
    chatRoomId: null,
    messageCount: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...partial,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('QuestTaskDetail edit queue', () => {
  it('rolls back only the failed edit when a later checklist toggle is queued', async () => {
    const first = deferred<QuestTaskRecord>();
    const second = deferred<QuestTaskRecord>();
    const onPatch = vi.fn(
      (_patch: {
        checklist?: Array<{ id?: number; done: boolean; text: string }>;
      }) => {
        if (onPatch.mock.calls.length === 1) return first.promise;
        return second.promise;
      },
    );

    render(
      <QuestTaskDetail
        task={taskFixture()}
        questName="Garden"
        locale="en"
        milestones={[
          {
            id: 1,
            questId: 1,
            name: 'Draft',
            description: '',
            dueDate: null,
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
            order: 1,
          },
        ]}
        spaceMembers={[]}
        canEdit
        boardHref="/quests/quest/garden/tasks"
        breadcrumb={{ space: 'Alpha', quest: 'Garden' }}
        onPatch={onPatch}
      />,
    );

    const boxes = screen.getAllByRole('checkbox');
    fireEvent.click(boxes[0] as HTMLElement);
    fireEvent.click(boxes[1] as HTMLElement);

    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(1));
    first.reject(new Error('save failed'));

    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(2));
    const secondPatch = onPatch.mock.calls[1]?.[0] as {
      checklist: Array<{ id?: number; done: boolean; text: string }>;
    };
    expect(secondPatch.checklist).toEqual([
      { id: 1, text: 'Item A', done: false, order: 1 },
      { id: 2, text: 'Item B', done: true, order: 2 },
    ]);

    const updated = taskFixture({
      checklist: [
        { id: 1, text: 'Item A', done: false, order: 1 },
        { id: 2, text: 'Item B', done: true, order: 2 },
      ],
    });
    second.resolve(updated);
    await waitFor(() => {
      const after = screen.getAllByRole('checkbox');
      expect(after[0]?.getAttribute('aria-checked')).toBe('false');
      expect(after[1]?.getAttribute('aria-checked')).toBe('true');
    });
  });

  it('does not let a stale checklist rollback clobber a newer edit on the same row', async () => {
    const first = deferred<QuestTaskRecord>();
    const second = deferred<QuestTaskRecord>();
    const third = deferred<QuestTaskRecord>();
    const onPatch = vi.fn(() => {
      if (onPatch.mock.calls.length === 1) return first.promise;
      if (onPatch.mock.calls.length === 2) return second.promise;
      return third.promise;
    });

    render(
      <QuestTaskDetail
        task={taskFixture()}
        questName="Garden"
        locale="en"
        milestones={[
          {
            id: 1,
            questId: 1,
            name: 'Draft',
            description: '',
            dueDate: null,
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
            order: 1,
          },
        ]}
        spaceMembers={[]}
        canEdit
        boardHref="/quests/quest/garden/tasks"
        breadcrumb={{ space: 'Alpha', quest: 'Garden' }}
        onPatch={onPatch}
      />,
    );

    const box = screen.getAllByRole('checkbox')[0] as HTMLElement;
    fireEvent.click(box);
    fireEvent.click(box);
    fireEvent.click(box);

    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(1));
    first.reject(new Error('save failed'));

    await waitFor(() => {
      expect(
        screen.getAllByRole('checkbox')[0]?.getAttribute('aria-checked'),
      ).toBe('true');
    });

    second.resolve(
      taskFixture({
        checklist: [
          { id: 1, text: 'Item A', done: true, order: 1 },
          { id: 2, text: 'Item B', done: false, order: 2 },
        ],
      }),
    );
    third.resolve(
      taskFixture({
        checklist: [
          { id: 1, text: 'Item A', done: true, order: 1 },
          { id: 2, text: 'Item B', done: false, order: 2 },
        ],
      }),
    );
    await waitFor(() => {
      expect(
        screen.getAllByRole('checkbox')[0]?.getAttribute('aria-checked'),
      ).toBe('true');
    });
  });

  it('does not wipe characters typed while a checklist add is in flight', async () => {
    const first = deferred<QuestTaskRecord>();
    const onPatch = vi.fn(() => first.promise);

    render(
      <QuestTaskDetail
        task={taskFixture({ checklist: [] })}
        questName="Garden"
        locale="en"
        milestones={[
          {
            id: 1,
            questId: 1,
            name: 'Draft',
            description: '',
            dueDate: null,
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
            order: 1,
          },
        ]}
        spaceMembers={[]}
        canEdit
        boardHref="/quests/quest/garden/tasks"
        breadcrumb={{ space: 'Alpha', quest: 'Garden' }}
        onPatch={onPatch}
      />,
    );

    const input = screen.getByPlaceholderText('ADD ITEM') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Verify checklist item 1' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: 'Verify checklist item 2' } });
    first.resolve(
      taskFixture({
        checklist: [
          { id: 11, text: 'Verify checklist item 1', done: false, order: 1 },
        ],
      }),
    );
    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(1));
    expect(input.value).toBe('Verify checklist item 2');
  });
});
