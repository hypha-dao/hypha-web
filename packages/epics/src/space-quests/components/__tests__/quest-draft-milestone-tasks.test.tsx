// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuestDraftMilestoneTasks } from '../quest-draft-milestone-tasks';

vi.mock('next/image', () => ({
  default: (props: { alt?: string; src?: string }) => (
    <img alt={props.alt ?? ''} src={props.src} />
  ),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const labels: Record<string, string> = {
      'tasks.oneTask': '1 task',
      'tasks.addTask': 'ADD TASK',
      'tasks.type.engineering': 'Engineering',
      'tasks.removeAssignee': 'Remove {name}',
    };
    return labels[key] ?? key;
  },
}));

afterEach(() => {
  cleanup();
});

describe('QuestDraftMilestoneTasks', () => {
  it('spaces draft task rows and uses the shared add-task Button', () => {
    render(
      <QuestDraftMilestoneTasks
        tasks={[{ title: 'Inline Task 1', type: 'engineering' }]}
        spaceMembers={[]}
        onChange={() => undefined}
      />,
    );

    const row = screen.getByTestId('draft-milestone-task-0');
    expect(row.className).toContain('px-3');
    expect(row.className).toContain('py-2.5');
    expect(row.className).toContain('border');
    expect(row.parentElement?.className).toContain('space-y-2.5');

    const add = screen.getByTestId('draft-milestone-add-task');
    expect(add.tagName).toBe('BUTTON');
    expect(add.className).toContain('min-h-10');
    expect(add.className).toContain('border-dashed');
    expect(add.className).not.toMatch(/(?:^|\s)h-8(?:\s|$)/);
  });
});
