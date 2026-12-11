// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuestTaskBoard } from '../quest-task-board';

vi.mock('next/image', () => ({
  default: (props: { alt?: string; src?: string }) => (
    <img alt={props.alt ?? ''} src={props.src} />
  ),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const labels: Record<string, string> = {
      'tasks.new': 'NEW TASK',
      'tasks.filterAll': 'All',
      'tasks.milestone': 'Milestone',
      'tasks.assignee': 'Assignee',
      'tasks.type.label': 'Type',
      'tasks.search': 'Search',
      'tasks.searchPlaceholder': 'Search tasks',
      'tasks.filteredCount': '{n} tasks',
      'tasks.statusColumn.todo': 'To do',
      'tasks.statusColumn.in_progress': 'In progress',
      'tasks.statusColumn.in_review': 'In review',
      'tasks.statusColumn.done': 'Done',
      'tasks.columnEmpty': 'No tasks',
    };
    return labels[key] ?? key;
  },
}));

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
});

describe('QuestTaskBoard toolbar', () => {
  it('uses the same labeled Button height as New quest, not h-8', () => {
    render(
      <QuestTaskBoard
        tasks={[]}
        milestones={[]}
        spaceMembers={[]}
        filters={{ milestone: 'all', assignee: 'all', type: 'all', q: '' }}
        onFiltersChange={() => undefined}
        onOpenTask={() => undefined}
        onMoveStatus={async () => undefined}
        onNewTask={() => undefined}
        canEdit
        spaceSlug="alpha"
        questSlug="garden"
      />,
    );

    const create = screen.getByTestId('quest-new-task');
    expect(create.tagName).toBe('BUTTON');
    expect(create.className).toContain('h-10');
    expect(create.className).toContain('min-h-10');
    expect(create.className).toContain('bg-foreground');
    expect(create.className).not.toMatch(/(?:^|\s)h-8(?:\s|$)/);
    expect(create.className).not.toMatch(/(?:^|\s)min-h-8(?:\s|$)/);
    expect(create.textContent).toContain('NEW TASK');
  });
});
