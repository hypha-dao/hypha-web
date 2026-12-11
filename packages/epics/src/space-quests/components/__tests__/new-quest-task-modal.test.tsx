// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React, { createContext, useContext } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuestSpaceMember } from '../../hooks/use-space-quests';
import {
  assigneePickerListKeyAction,
  keepPortaledLayerOpen,
  moveAssigneeHighlight,
  NewQuestTaskModal,
} from '../new-quest-task-modal';

vi.mock('next/image', () => ({
  default: (props: { alt?: string; src?: string }) => (
    <img alt={props.alt ?? ''} src={props.src} />
  ),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const labels: Record<string, string> = {
      'tasks.newTitle': 'New task',
      'tasks.close': 'Close',
      'tasks.title': 'TITLE',
      'tasks.description': 'DESCRIPTION',
      'tasks.milestone': 'Milestone',
      'tasks.milestoneRequired': 'Select a milestone.',
      'tasks.status.label': 'STATUS',
      'tasks.status.todo': 'To do',
      'tasks.type.label': 'TYPE',
      'tasks.type.engineering': 'Engineering',
      'tasks.type.design': 'Design',
      'tasks.type.research': 'Research',
      'tasks.type.content': 'Content',
      'tasks.type.qa': 'QA',
      'tasks.type.ops': 'Ops',
      'tasks.assignees': 'ASSIGNEES',
      'tasks.searchMembers': 'Search members',
      'tasks.membersOf': 'Members of {space}',
      'tasks.assigneeHelper': 'Anyone in {space} can be assigned.',
      'tasks.removeAssignee': 'Remove {name}',
      'tasks.cancel': 'CANCEL',
      'tasks.create': 'CREATE TASK',
    };
    return labels[key] ?? key;
  },
}));

const PopoverCtx = createContext<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>({ open: false, onOpenChange: () => undefined });

vi.mock('@hypha-platform/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@hypha-platform/ui')>();
  return {
    ...actual,
    RichTextEditor: () => <div data-testid="new-task-description" />,
    Dialog: ({
      children,
      open,
    }: {
      children: React.ReactNode;
      open: boolean;
    }) => (open ? <div>{children}</div> : null),
    DialogContent: React.forwardRef<
      HTMLDivElement,
      { children?: React.ReactNode; 'data-testid'?: string }
    >(({ children, ...props }, ref) => (
      <div ref={ref} role="dialog" data-testid={props['data-testid']}>
        {children}
      </div>
    )),
    DialogTitle: ({ children }: { children: React.ReactNode }) => (
      <h2>{children}</h2>
    ),
    DialogDescription: ({ children }: { children: React.ReactNode }) => (
      <p>{children}</p>
    ),
    Popover: ({
      children,
      open,
      onOpenChange,
    }: {
      children: React.ReactNode;
      open: boolean;
      onOpenChange: (open: boolean) => void;
    }) => (
      <PopoverCtx.Provider value={{ open, onOpenChange }}>
        {children}
      </PopoverCtx.Provider>
    ),
    PopoverTrigger: ({ children }: { children: React.ReactNode }) => {
      const ctx = useContext(PopoverCtx);
      return (
        <div
          onClick={() => ctx.onOpenChange(!ctx.open)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              ctx.onOpenChange(!ctx.open);
            }
          }}
        >
          {children}
        </div>
      );
    },
    PopoverContent: ({
      children,
      onPointerDown,
      onKeyDown,
    }: {
      children?: React.ReactNode;
      onPointerDown?: React.PointerEventHandler<HTMLDivElement>;
      onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
    }) => {
      const ctx = useContext(PopoverCtx);
      if (!ctx.open) return null;
      return (
        <div
          data-testid="new-task-assignee-picker"
          data-new-task-assignee-picker=""
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
        >
          {children}
        </div>
      );
    },
  };
});

afterEach(() => {
  cleanup();
});

const members = [
  {
    personId: 11,
    name: 'Ada Lovelace',
    avatarUrl: null,
    nickname: null,
    person: { id: 11 },
  },
  {
    personId: 22,
    name: 'Vlad Hramtsov',
    avatarUrl: null,
    nickname: null,
    person: { id: 22 },
  },
] as QuestSpaceMember[];

function renderModal(onOpenChange = vi.fn()) {
  render(
    <NewQuestTaskModal
      open
      onOpenChange={onOpenChange}
      questName="Garden"
      spaceName="QA Tasks 2978"
      milestones={[
        {
          id: 1,
          questId: 1,
          order: 1,
          name: 'Draft',
          description: '',
          dueDate: null,
          ownerName: null,
          ownerPersonId: null,
          status: 'not_started',
        },
      ]}
      spaceMembers={members}
      onCreate={() => undefined}
    />,
  );
  return onOpenChange;
}

describe('assignee picker keyboard helpers', () => {
  it('wraps highlight movement and selects on Enter', () => {
    expect(moveAssigneeHighlight(0, 2, 1)).toBe(1);
    expect(moveAssigneeHighlight(1, 2, 1)).toBe(0);
    expect(assigneePickerListKeyAction('ArrowDown', 0, 2)).toEqual({
      highlightIndex: 1,
      select: false,
      close: false,
    });
    expect(assigneePickerListKeyAction('Enter', 1, 2)).toEqual({
      highlightIndex: 1,
      select: true,
      close: false,
    });
    expect(assigneePickerListKeyAction('Escape', 1, 2)).toEqual({
      highlightIndex: 1,
      select: false,
      close: true,
    });
  });
});

describe('NewQuestTaskModal assignee picker', () => {
  it('portals the picker into the dialog instead of document.body', () => {
    const source = readFileSync(
      resolve(__dirname, '../new-quest-task-modal.tsx'),
      'utf8',
    );
    expect(source).toContain('modal={false}');
    expect(source).toContain('container={dialogHost ?? undefined}');
    expect(source).toContain('collisionBoundary={dialogHost ?? undefined}');
    expect(source).toContain('side="top"');
  });

  it('does not dismiss the dialog when the event is inside the picker', () => {
    const preventDefault = vi.fn();
    const picker = document.createElement('div');
    picker.setAttribute('data-new-task-assignee-picker', '');
    const button = document.createElement('button');
    picker.appendChild(button);
    keepPortaledLayerOpen({ target: button, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('selects a member on click and keeps the typed title in the open modal', () => {
    const onOpenChange = renderModal();
    fireEvent.change(screen.getByTestId('new-task-title'), {
      target: { value: 'Write the brief' },
    });
    fireEvent.click(screen.getByTestId('new-task-search-members'));
    fireEvent.pointerDown(screen.getByTestId('new-task-assignee-22'));

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByTestId('new-quest-task-modal')).toBeTruthy();
    expect(
      (screen.getByTestId('new-task-title') as HTMLInputElement).value,
    ).toBe('Write the brief');
    expect(screen.getByText('Vlad Hramtsov')).toBeTruthy();
    expect(screen.queryByTestId('new-task-assignee-picker')).toBeNull();
  });

  it('selects the highlighted member with ArrowDown and Enter', () => {
    const onOpenChange = renderModal();
    fireEvent.change(screen.getByTestId('new-task-title'), {
      target: { value: 'Ship the board' },
    });
    fireEvent.click(screen.getByTestId('new-task-search-members'));
    const search = screen.getByTestId('new-task-assignee-search');
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(
      (screen.getByTestId('new-task-title') as HTMLInputElement).value,
    ).toBe('Ship the board');
    expect(screen.getByText('Vlad Hramtsov')).toBeTruthy();
  });
});
