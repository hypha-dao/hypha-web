// @vitest-environment jsdom

import React, { useState } from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuestRecord, QuestTaskRecord } from '@hypha-platform/core/client';
import { COMPACT_EDITOR_TOOLBAR_BUTTON_CLASS } from '@hypha-platform/ui';
import {
  QuestDetailSubheading,
  QuestDraftParticipantsCard,
  QuestMilestonesCard,
  QuestParticipantsCard,
  QuestRewardStrip,
  QuestTargetDateCard,
  questMilestoneMetaLines,
  questParticipantRoleText,
  resolveQuestLeadIdentity,
} from '../quest-detail-presentation';
import { QuestSectionMarkdown } from '../quest-section-markdown';
import { storedQuestRichText } from '../../utils/quest-rich-text';
import {
  EditQuestGoalModal,
  EditQuestMembersModal,
  EditQuestMilestonesModal,
  EditQuestScopeModal,
  EditQuestSuccessModal,
  type EditableQuestMember,
} from '../quest-section-edit-modals';
import type { QuestSpaceMember } from '../../hooks/use-space-quests';
import {
  QUEST_LIST_GRID_CLASS,
  QUEST_LIST_TITLE_CLASS,
  QuestCard,
  questCardTargetLabel,
} from '../space-quests-section';

vi.mock('next/image', () => ({
  default: (props: { alt?: string; src?: string }) => (
    <img alt={props.alt ?? ''} src={props.src} />
  ),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => {
    const labels: Record<string, string> = {
      'milestones.status.not_started': 'Not started',
      'milestones.status.in_progress': 'In progress',
      'milestones.status.done': 'Done',
      'activity.proposalRejected': 'proposal rejected',
      'tasks.milestoneHint':
        'Click a milestone to see its description and tasks.',
      'tasks.description': 'DESCRIPTION',
      'tasks.owner': 'Owner',
      'tasks.tab': 'TASKS',
      'tasks.doneOfTotal': '{done} of {total} done',
      'tasks.openBoard': 'OPEN BOARD',
      'tasks.addTask': 'ADD TASK',
      'tasks.addTaskHint': 'Opens New task with {milestone} selected',
      'tasks.type.engineering': 'Engineering',
      'tasks.status.todo': 'To do',
      'tasks.onTasks': 'ON TASKS',
      'milestones.removeWithTasks':
        'Remove {name}? Its tasks will also be deleted.',
      'milestones.removeConfirm': 'Remove milestone',
      'milestones.removeKeep': 'Keep milestone',
      'milestones.nameRequiredWithTasks':
        'Name this milestone before saving. It still has tasks.',
    };
    return labels[key] ?? key;
  },
}));

afterEach(() => {
  cleanup();
});

function follows(before: Element, after: Element) {
  return (
    (before.compareDocumentPosition(after) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
}

describe('quest detail presentation', () => {
  it('orders Lead, then the avatar, then the saved name', () => {
    expect(resolveQuestLeadIdentity({ leadName: '  ' })).toBeNull();
    expect(resolveQuestLeadIdentity({ leadName: 'Lead' })?.name).toBe('Lead');
    render(
      <QuestDetailSubheading
        lead={resolveQuestLeadIdentity({
          leadName: 'Ada Lovelace',
          avatarSrc: '/ada.png',
          personId: 4,
        })}
      />,
    );
    const label = screen.getByTestId('quest-lead-label');
    const avatar = screen.getByTestId('quest-lead-avatar');
    const name = screen.getByTestId('quest-lead-name');
    expect(label.textContent).toBe('Lead');
    expect(name.textContent).toBe('Ada Lovelace');
    expect(follows(label, avatar)).toBe(true);
    expect(follows(avatar, name)).toBe(true);
    expect(screen.queryByText(/^Target/)).toBeNull();
    expect(screen.queryByTestId('quest-header-progress')).toBeNull();
    expect(screen.queryByText(/Milestone \d+ of/)).toBeNull();
    expect(screen.queryByText('No milestones yet')).toBeNull();
  });

  it('stacks milestone title, owner, and date on separate lines and expands independently', () => {
    expect(
      questMilestoneMetaLines(
        { ownerName: 'Grace Hopper', dueDate: '2026-11-20' },
        'en',
      ),
    ).toEqual({ owner: 'Grace Hopper', date: '20 November 2026' });
    expect(
      questMilestoneMetaLines({ ownerName: '   ', dueDate: '' }, 'en'),
    ).toEqual({ owner: null, date: null });

    render(
      <QuestMilestonesCard
        locale="en"
        milestones={[
          {
            id: 1,
            order: 1,
            name: 'Draft the brief',
            description: 'Write the first pass',
            dueDate: '2026-11-20',
            ownerName: 'Grace Hopper',
            status: 'not_started',
          },
          {
            id: 2,
            order: 2,
            name: 'Review',
            description: '',
            dueDate: null,
            ownerName: null,
            status: 'in_progress',
          },
          {
            id: 3,
            order: 3,
            name: 'Ship',
            description: 'Release notes',
            dueDate: '2026-12-01',
            ownerName: '  ',
            status: 'not_started',
          },
        ]}
      />,
    );

    const owner = screen.getByTestId('quest-milestone-owner-1');
    const date = screen.getByTestId('quest-milestone-date-1');
    expect(owner.textContent).toContain('Grace Hopper');
    expect(owner.querySelector('[aria-hidden]')?.textContent).toBe('G');
    expect(date.textContent).toBe('20 November 2026');
    expect(owner.nextElementSibling).toBe(date);
    expect(owner.className).toContain('flex');
    expect(owner.className).toContain('items-center');
    expect(owner.className).toContain('text-2');
    expect(owner.className).toContain('leading-relaxed');
    expect(date.className).toContain('block');
    expect(date.className).toContain('text-2 leading-relaxed text-neutral-11');
    expect(screen.getByText('Draft the brief').className).toContain('text-2');
    expect(screen.getByText('Draft the brief').className).toContain(
      'leading-relaxed',
    );
    expect(
      screen.getByRole('heading', { name: 'Milestones' }).className,
    ).toContain('text-[15px]');
    expect(screen.queryByText(/Click a milestone to expand/)).toBeNull();
    expect(owner.parentElement?.textContent).not.toContain('·');
    expect(owner.parentElement?.textContent).not.toContain('—');
    expect(screen.queryByTestId('quest-milestone-owner-2')).toBeNull();
    expect(screen.queryByTestId('quest-milestone-date-2')).toBeNull();
    expect(screen.queryByTestId('quest-milestone-owner-3')).toBeNull();
    expect(screen.getByTestId('quest-milestone-date-3').textContent).toBe(
      '1 December 2026',
    );
    const overview = screen.getByTestId('quest-overview-milestones');
    expect(overview.textContent?.indexOf('M1')).toBeLessThan(
      overview.textContent?.indexOf('M2') ?? -1,
    );
    expect(overview.textContent?.indexOf('Draft the brief')).toBeLessThan(
      overview.textContent?.indexOf('Review') ?? -1,
    );

    const first = screen.getByTestId('quest-milestone-toggle-1');
    const second = screen.getByTestId('quest-milestone-toggle-2');
    expect(second.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(first);
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Write the first pass')).toBeTruthy();
    fireEvent.click(second);
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(second.getAttribute('aria-expanded')).toBe('false');
    const description = screen.getByText('Write the first pass').closest('div');
    expect(description?.className).toContain('text-2');
    expect(description?.className).toContain('leading-relaxed');
  });

  it('gives inline milestone tasks padding, gaps, and a shared add-task button', () => {
    const onAddTask = vi.fn();
    render(
      <QuestMilestonesCard
        locale="en"
        canEdit
        onAddTask={onAddTask}
        milestones={[
          {
            id: 2,
            order: 2,
            name: 'Review',
            description: 'Notes',
            dueDate: null,
            ownerName: null,
            status: 'in_progress',
          },
        ]}
        tasks={[
          taskRow({
            slug: 'inline-task-1',
            title: 'Inline Task 1',
            milestoneId: 2,
          }),
          taskRow({
            id: 12,
            slug: 'qa-board-task-3',
            title: 'QA Board Task 3',
            milestoneId: 2,
          }),
        ]}
      />,
    );

    const first = screen.getByTestId('quest-milestone-task-inline-task-1');
    const second = screen.getByTestId('quest-milestone-task-qa-board-task-3');
    const add = screen.getByTestId('quest-milestone-add-task-2');
    expect(first.className).toContain('px-3');
    expect(first.className).toContain('py-2.5');
    expect(first.className).toContain('border');
    expect(first.className).toContain('gap-3');
    expect(first.parentElement?.className).toContain('space-y-2');
    expect(second.className).toContain('py-2.5');
    expect(add.tagName).toBe('BUTTON');
    expect(add.className).toContain('min-h-10');
    expect(add.className).toContain('border-dashed');
    expect(add.className).not.toMatch(/(?:^|\s)h-8(?:\s|$)/);
    fireEvent.click(add);
    expect(onAddTask).toHaveBeenCalledWith(2);
  });

  it('shows the assigned member photo, or initials when there is none', () => {
    const restore = withLoadedAvatars();
    try {
      render(
        <QuestMilestonesCard
          locale="en"
          milestones={[
            {
              id: 1,
              order: 1,
              name: 'Draft the brief',
              description: '',
              dueDate: null,
              ownerName: 'Ada Lovelace',
              status: 'not_started',
              avatarSrc: 'https://cdn.example/ada.png',
              personId: 4,
            },
          ]}
        />,
      );
      const owner = screen.getByTestId('quest-milestone-owner-1');
      expect(
        within(owner)
          .getByRole('img', { name: "Ada Lovelace's avatar" })
          .getAttribute('src'),
      ).toBe('https://cdn.example/ada.png');
      expect(within(owner).getByText('Ada Lovelace')).toBeTruthy();
    } finally {
      restore();
    }
  });

  it('keeps participant roles and points without a responsibilities count', () => {
    expect(
      questParticipantRoleText({ roleLabel: '  ', isLead: false }),
    ).toBeNull();
    expect(questParticipantRoleText({ roleLabel: null, isLead: true })).toBe(
      'Lead',
    );
    expect(
      questParticipantRoleText({ roleLabel: 'Writer', isLead: true }),
    ).toBe('Writer');

    render(
      <QuestParticipantsCard
        members={[
          {
            id: 7,
            memberName: 'Ada Lovelace',
            roleLabel: 'Researcher',
            responsibilities: ['Write the brief', 'Review the draft'],
          },
          {
            id: 8,
            memberName: 'Grace Hopper',
            roleLabel: 'Participant',
            isLead: false,
            responsibilities: ['Own the checklist'],
          },
        ]}
      />,
    );
    const participantsHeading = screen.getByRole('heading', {
      name: 'Participants',
    });
    expect(participantsHeading.textContent).toBe('Participants');
    expect(participantsHeading.className).toContain('font-display');
    expect(participantsHeading.className).toContain('text-[15px]');
    expect(participantsHeading.className).toContain('font-semibold');
    expect(participantsHeading.className).not.toMatch(
      /(?:^|\s)uppercase(?:\s|$)/,
    );
    expect(screen.getByText('Ada Lovelace').className).not.toMatch(
      /(?:^|\s)uppercase(?:\s|$)/,
    );
    expect(screen.getByText('Ada Lovelace').className).toContain('text-[13px]');
    expect(screen.getByText('Ada Lovelace').className).not.toContain(
      'text-[15px]',
    );
    expect(screen.getByText('Ada Lovelace').className).not.toContain('text-3');
    expect(screen.getByText('Ada Lovelace').className).toContain(
      'leading-relaxed',
    );
    expect(screen.getByText('Researcher').className).not.toMatch(
      /(?:^|\s)uppercase(?:\s|$)/,
    );
    expect(screen.getByText('Researcher').className).toContain('text-[12px]');
    expect(screen.getByText('Researcher').className).not.toContain('text-2');
    expect(screen.getByText('Researcher').className).toContain(
      'leading-relaxed',
    );
    const responsibility = screen.getByText('Responsibility');
    expect(responsibility.className).toBe(
      'text-2 font-semibold leading-relaxed text-foreground',
    );
    expect(responsibility.className).not.toMatch(/(?:^|\s)uppercase(?:\s|$)/);
    expect(responsibility.className).not.toContain('tracking');
    expect(screen.queryByText('RESPONSIBILITY')).toBeNull();
    expect(screen.queryByText(/\d+\s+responsibilit/i)).toBeNull();
    expect(screen.getByText('Researcher')).toBeTruthy();
    expect(screen.queryByText('Participant')).toBeNull();
    const ada = screen.getByTestId('quest-participant-toggle-7');
    const grace = screen.getByTestId('quest-participant-toggle-8');
    expect(ada.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(grace);
    expect(ada.getAttribute('aria-expanded')).toBe('true');
    expect(grace.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Write the brief')).toBeTruthy();
    expect(screen.getByText('Review the draft')).toBeTruthy();
    expect(screen.getByText('Own the checklist')).toBeTruthy();
    fireEvent.click(ada);
    expect(ada.getAttribute('aria-expanded')).toBe('false');
    expect(grace.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows a participant photo and keeps the initial when there is no avatar', () => {
    const restore = withLoadedAvatars();
    try {
      render(
        <QuestParticipantsCard
          members={[
            {
              id: 7,
              memberName: 'Ada Lovelace',
              roleLabel: 'Researcher',
              responsibilities: [],
              avatarSrc: 'https://cdn.example/ada.png',
              personId: 4,
            },
            {
              id: 8,
              memberName: 'Grace Hopper',
              roleLabel: null,
              responsibilities: [],
            },
          ]}
        />,
      );
      const adaPhoto = screen.getByRole('img', {
        name: "Ada Lovelace's avatar",
      });
      expect(adaPhoto.getAttribute('src')).toBe('https://cdn.example/ada.png');
      expect(adaPhoto.parentElement?.className).toContain('w-[32px]');
      expect(adaPhoto.parentElement?.className).toContain('h-[32px]');
      const grace = screen.getByTestId('quest-participant-toggle-8');
      expect(grace.querySelector('img')).toBeNull();
      const initial = grace.querySelector('span.bg-foreground');
      expect(initial?.textContent).toBe('G');
      expect(initial?.className).toContain('size-8');
    } finally {
      restore();
    }
  });

  it('shows a Target Date card only through the formatted value', () => {
    render(<QuestTargetDateCard label="20 November 2026" />);
    expect(screen.getByRole('heading', { name: 'Target Date' })).toBeTruthy();
    const value = screen.getByTestId('quest-target-date-value');
    expect(value.textContent).toBe('20 November 2026');
    expect(value.className).toBe('text-2 leading-relaxed text-neutral-11');
  });

  it('lays reward tokens out as compact wrapping boxes', () => {
    render(
      <QuestRewardStrip
        rewards={[
          { amount: '250', token: 'USDC' },
          { amount: '10', token: 'HYPHA' },
        ]}
      />,
    );
    const strip = screen.getByTestId('quest-reward-strip');
    expect(strip.className).toContain('flex-wrap');
    expect(strip.className).not.toContain('grid-cols-2');
    expect(strip.textContent).toContain('250');
    expect(
      Array.from(strip.children).every((child) =>
        (child as HTMLElement).className.includes('w-[11.5rem]'),
      ),
    ).toBe(true);
    expect(screen.getByText('250')).toBeTruthy();
    expect(screen.getAllByText('USDC').length).toBeGreaterThan(0);
  });
});

describe('participant role editor', () => {
  it('edits the stored role and preserves the other participant fields', () => {
    const onSave = vi.fn();
    render(
      <EditQuestMembersModal
        open
        onOpenChange={() => undefined}
        members={[
          {
            id: 11,
            personId: 4,
            memberName: 'Ada Lovelace',
            memberAvatarUrl: null,
            roleLabel: 'Researcher',
            responsibilities: ['Write the brief', 'Review the draft'],
          },
          {
            id: 12,
            personId: 5,
            memberName: 'Grace Hopper',
            roleLabel: null,
            responsibilities: ['Own the checklist'],
          },
        ]}
        onSave={onSave}
      />,
    );

    const adaRole = screen.getByTestId(
      'quest-participant-role-0',
    ) as HTMLInputElement;
    const graceRole = screen.getByTestId(
      'quest-participant-role-1',
    ) as HTMLInputElement;
    expect(adaRole.value).toBe('Researcher');
    expect(graceRole.value).toBe('');
    expect(adaRole.className).toContain('h-10');
    fireEvent.change(adaRole, { target: { value: 'Writer' } });
    fireEvent.change(graceRole, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 11,
        personId: 4,
        memberName: 'Ada Lovelace',
        roleLabel: 'Writer',
        responsibilities: ['Write the brief', 'Review the draft'],
      }),
      expect.objectContaining({
        id: 12,
        personId: 5,
        memberName: 'Grace Hopper',
        roleLabel: null,
        responsibilities: ['Own the checklist'],
      }),
    ]);

    const saved = onSave.mock.calls[0][0] as Array<{
      id: number;
      memberName: string;
      roleLabel: string | null;
      responsibilities: string[];
      isLead?: boolean;
    }>;
    cleanup();
    render(
      <QuestParticipantsCard
        members={saved.map((member) => ({
          ...member,
          isLead: member.id === 12,
        }))}
      />,
    );
    expect(screen.getByText('Writer')).toBeTruthy();
    expect(screen.getByText('Lead')).toBeTruthy();
    expect(screen.queryByText('Member')).toBeNull();
  });

  it('shows an accepted local role on the draft overview and keeps it when reopened', () => {
    const initial: EditableQuestMember[] = [
      {
        personId: 9,
        memberName: 'QA Tester',
        roleLabel: null,
        responsibilities: ['Run the checklist', 'Record the result'],
      },
    ];

    function LocalDraftParticipants() {
      const [members, setMembers] = useState(initial);
      const [open, setOpen] = useState(false);
      return (
        <>
          <QuestDraftParticipantsCard
            members={members.map((member) => ({
              memberName: member.memberName,
              roleLabel: member.roleLabel,
              responsibilities: member.responsibilities,
              personId: member.personId ?? undefined,
            }))}
            onEdit={() => setOpen(true)}
          />
          <EditQuestMembersModal
            open={open}
            onOpenChange={setOpen}
            members={members}
            onSave={setMembers}
          />
        </>
      );
    }

    render(<LocalDraftParticipants />);

    const overview = screen.getByTestId('draft-section-members');
    const participantsLabel = within(overview).getByText('Participants');
    expect(participantsLabel.textContent).toBe('Participants');
    expect(participantsLabel.className).toContain('uppercase');
    expect(participantsLabel.className).toContain('tracking-[0.08em]');
    expect(within(overview).getByText('QA Tester').className).not.toMatch(
      /(?:^|\s)uppercase(?:\s|$)/,
    );
    expect(within(overview).queryByText('MEMBERS')).toBeNull();
    expect(within(overview).getByText('QA Tester')).toBeTruthy();
    expect(within(overview).getByText('Run the checklist')).toBeTruthy();
    expect(within(overview).getByText('Record the result')).toBeTruthy();
    expect(within(overview).queryByText('QA runner')).toBeNull();
    expect(within(overview).queryByText('Member')).toBeNull();

    fireEvent.click(overview);
    const role = screen.getByTestId(
      'quest-participant-role-0',
    ) as HTMLInputElement;
    expect(role.value).toBe('');
    fireEvent.change(role, { target: { value: 'QA runner' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const updated = screen.getByTestId('draft-section-members');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      within(updated).getByTestId('draft-participant-role-0').textContent,
    ).toBe('QA runner');
    expect(within(updated).getByText('QA Tester')).toBeTruthy();
    expect(within(updated).getByText('Run the checklist')).toBeTruthy();
    expect(within(updated).getByText('Record the result')).toBeTruthy();

    fireEvent.click(updated);
    const reopened = screen.getByTestId(
      'quest-participant-role-0',
    ) as HTMLInputElement;
    expect(reopened.value).toBe('QA runner');
    expect(screen.getByDisplayValue('Run the checklist')).toBeTruthy();
    expect(screen.getByDisplayValue('Record the result')).toBeTruthy();
  });
});

describe('milestone editor', () => {
  it('drops the insert instruction, uses Add milestone here, and keeps a neutral card', () => {
    render(
      <EditQuestMilestonesModal
        open
        onOpenChange={() => undefined}
        milestones={[
          {
            id: 1,
            name: 'Draft',
            description: 'Notes',
            dueDate: '2026-11-20',
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
          },
          {
            id: 2,
            name: 'Review',
            description: '',
            dueDate: null,
            ownerName: 'Ada Lovelace',
            ownerPersonId: null,
            status: 'not_started',
          },
        ]}
        onSave={() => undefined}
      />,
    );

    expect(screen.queryByText(/inserted after/i)).toBeNull();
    expect(screen.queryByText(/No need to write/i)).toBeNull();
    expect(screen.queryByText(/Hover between/i)).toBeNull();
    const insert = screen.getByTestId('insert-milestone-before-2');
    expect(insert.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Add milestone here',
    );
    expect(insert.className).not.toMatch(/3d3d8f|f3f3fa|rounded-full/);
    expect(insert.className).toContain('border-border');
    expect(insert.className).toContain('bg-background');
    fireEvent.click(insert);
    expect(screen.queryByText(/inserted after/i)).toBeNull();
    expect(screen.getAllByText(/Add milestone here/).length).toBeGreaterThan(0);
    expect(screen.getByText('M1')).toBeTruthy();
    expect(screen.getByDisplayValue('Draft')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move M1 up' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('button', { name: 'Move M3 down' })).toHaveProperty(
      'disabled',
      true,
    );

    const owner = screen.getByTestId('quest-milestone-owner-1');
    const combobox = within(owner).getByRole('combobox');
    expect(combobox.className).toContain('px-3');
    expect(combobox.className).toContain('text-left');
    expect(combobox.className).toContain('justify-between');
    expect(combobox.className).toContain('normal-case');
    expect(combobox.className).not.toMatch(/(?:^|\s)uppercase(?:\s|$)/);
    expect(within(owner).getByText('Unassigned')).toBeTruthy();

    const heading = screen.getAllByRole('button', { name: 'Heading 1' })[0];
    const bold = screen.getAllByRole('button', { name: 'Bold' })[0];
    if (!heading || !bold) {
      throw new Error('Expected Heading 1 and Bold toolbar controls');
    }
    for (const control of [heading, bold]) {
      expect(control.className).toContain('min-h-[32px]');
      expect(control.className).toContain('h-[32px]');
      expect(control.className).toContain('w-[32px]');
      expect(control.getAttribute('aria-label')).toBeTruthy();
      expect(control.className).not.toContain('min-h-8');
      expect(control.className).not.toContain('h-9');
    }
    expect(COMPACT_EDITOR_TOOLBAR_BUTTON_CLASS).toContain('32px');
    const toolbars = screen.getAllByRole('toolbar');
    expect(toolbars.length).toBeGreaterThan(0);
    for (const toolbar of toolbars) {
      expect(toolbar.getAttribute('data-toolbar-density')).toBe('compact');
    }
  });

  it('moves a milestone with the keyboard-accessible up and down buttons and saves that order', () => {
    const onSave = vi.fn();
    render(
      <EditQuestMilestonesModal
        open
        onOpenChange={() => undefined}
        milestones={[
          {
            id: 1,
            name: 'Draft',
            description: 'Notes',
            dueDate: '2026-11-20',
            ownerName: null,
            ownerPersonId: null,
            status: 'in_progress',
          },
          {
            id: 2,
            name: 'Review',
            description: 'Read',
            dueDate: null,
            ownerName: 'Ada Lovelace',
            ownerPersonId: 4,
            status: 'done',
          },
        ]}
        showStatusSelect
        onSave={onSave}
      />,
    );

    const down = screen.getByRole('button', { name: 'Move M1 down' });
    expect(down.tagName).toBe('BUTTON');
    expect(down.getAttribute('type')).toBe('button');
    fireEvent.click(down);
    const draft = screen.getByDisplayValue('Draft');
    const review = screen.getByDisplayValue('Review');
    expect(
      review.compareDocumentPosition(draft) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0]?.[0] as Array<{
      id?: number;
      name: string;
      status: string;
    }>;
    expect(saved.map((row) => row.name)).toEqual(['Review', 'Draft']);
    expect(saved.map((row) => row.id)).toEqual([2, 1]);
    expect(saved.map((row) => row.status)).toEqual(['done', 'in_progress']);
  });

  it('asks before removing a milestone that has tasks, then deletes it on confirm', () => {
    render(
      <EditQuestMilestonesModal
        open
        onOpenChange={() => undefined}
        milestones={[
          {
            id: 1,
            name: 'Draft',
            description: 'Notes',
            dueDate: null,
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
            tasks: [{ title: 'Draw columns', type: 'design' }],
          },
          {
            id: 2,
            name: 'Review',
            description: '',
            dueDate: null,
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
          },
          {
            id: 3,
            name: 'Ship',
            description: '',
            dueDate: null,
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
          },
        ]}
        onSave={() => undefined}
      />,
    );

    fireEvent.click(screen.getByTestId('remove-milestone-1'));
    expect(screen.getByTestId('remove-milestone-confirm')).toBeTruthy();
    expect(screen.getByDisplayValue('Review')).toBeTruthy();
    expect(screen.queryByDisplayValue('Draft')).toBeNull();

    fireEvent.click(screen.getByTestId('cancel-remove-milestone'));
    expect(screen.queryByTestId('remove-milestone-confirm')).toBeNull();
    expect(screen.getByDisplayValue('Draft')).toBeTruthy();

    fireEvent.click(screen.getByTestId('remove-milestone-2'));
    expect(screen.queryByTestId('remove-milestone-confirm')).toBeNull();
    expect(screen.queryByDisplayValue('Review')).toBeNull();
    expect(screen.getByDisplayValue('Draft')).toBeTruthy();
    expect(screen.getByDisplayValue('Ship')).toBeTruthy();

    fireEvent.click(screen.getByTestId('remove-milestone-1'));
    fireEvent.click(screen.getByTestId('confirm-remove-milestone'));
    expect(screen.queryByTestId('remove-milestone-confirm')).toBeNull();
    expect(screen.queryByDisplayValue('Draft')).toBeNull();
    expect(screen.getByDisplayValue('Ship')).toBeTruthy();
  });

  it('blocks save when a blank-named milestone still has tasks', () => {
    const onSave = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <EditQuestMilestonesModal
        open
        onOpenChange={onOpenChange}
        milestones={[
          {
            id: 1,
            name: '',
            description: '',
            dueDate: null,
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
            tasks: [{ title: 'Draw columns', type: 'design' }],
          },
          {
            id: 2,
            name: 'Review',
            description: '',
            dueDate: null,
            ownerName: null,
            ownerPersonId: null,
            status: 'not_started',
          },
        ]}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('milestone-name-required')).toBeTruthy();

    const nameInputs = screen.getAllByPlaceholderText(
      'e.g. Draft review with stewards',
    );
    fireEvent.change(nameInputs[0] as HTMLInputElement, {
      target: { value: 'Draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0]?.[0] as Array<{ name: string }>;
    expect(saved.map((row) => row.name)).toEqual(['Draft', 'Review']);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('uses the milestone description editor size for the other section editors', () => {
    const onOpenChange = () => undefined;
    const assertCompactEditor = () => {
      const toolbar = screen.getByRole('toolbar');
      expect(toolbar.getAttribute('data-toolbar-density')).toBe('compact');
      for (const name of ['Heading 1', 'Bold', 'Bullet list']) {
        const control = screen.getByRole('button', { name });
        expect(control.className).toContain('h-[32px]');
        expect(control.className).toContain('w-[32px]');
        expect(control.className).not.toContain('min-h-8');
      }
    };

    render(
      <EditQuestGoalModal
        open
        onOpenChange={onOpenChange}
        value="## Goal heading"
        onSave={() => undefined}
      />,
    );
    assertCompactEditor();
    cleanup();

    render(
      <EditQuestScopeModal
        open
        onOpenChange={onOpenChange}
        scopeIn={['In']}
        scopeOut={['Out']}
        onSave={() => undefined}
      />,
    );
    const scopeToolbars = screen.getAllByRole('toolbar');
    expect(scopeToolbars).toHaveLength(2);
    for (const toolbar of scopeToolbars) {
      expect(toolbar.getAttribute('data-toolbar-density')).toBe('compact');
    }
    cleanup();

    render(
      <EditQuestSuccessModal
        open
        onOpenChange={onOpenChange}
        value="- Done"
        onSave={() => undefined}
      />,
    );
    assertCompactEditor();
  });
});

function taskRow(
  overrides: Partial<QuestTaskRecord> &
    Pick<QuestTaskRecord, 'slug' | 'title' | 'milestoneId'>,
): QuestTaskRecord {
  return {
    id: 11,
    questId: 1,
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
    ...overrides,
  };
}

function questFixture(
  overrides: Partial<QuestRecord> & Pick<QuestRecord, 'slug' | 'name'>,
): QuestRecord {
  return {
    id: 1,
    uid: 'quest_01h455vb4pex5vsknk084sn02q',
    spaceId: 1,
    spaceSlug: 'alpha',
    spaceTitle: 'Alpha',
    goal: 'Ship the checklist',
    scopeIn: [],
    scopeOut: [],
    scopeInMarkdown: '',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    status: 'active',
    targetDate: null,
    leadPersonId: 1,
    leadName: 'Ada Lovelace',
    leadAvatarUrl: null,
    creatorPersonId: 1,
    origin: { kind: 'app', clientLabel: null },
    proposalDocumentId: null,
    proposalSlug: null,
    proposalWeb3Id: null,
    proposalStatus: null,
    acceptedAt: null,
    chatRoomId: null,
    health: {
      state: 'on_track',
      marker: 80,
      summary: '',
      updatesThisWeek: 0,
      lastUpdateAt: null,
      generatedAt: null,
      daysToTarget: 12,
    },
    stewardHealthSummaries: false,
    memberUpdateAlerts: false,
    deliverablesEnabled: false,
    milestones: [],
    members: [],
    deliverables: [],
    updates: [],
    tasks: [],
    latestUpdateLine: null,
    latestUpdateAt: '2026-11-01T00:00:00.000Z',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('quest list cards', () => {
  it('matches the space tab title classes and omits a missing target row', () => {
    expect(QUEST_LIST_TITLE_CLASS).toContain('craft-page-title');
    expect(QUEST_LIST_TITLE_CLASS).toContain('text-6');
    expect(QUEST_LIST_TITLE_CLASS).toContain('font-medium');
    expect(QUEST_LIST_TITLE_CLASS).not.toContain('text-[22px]');
    expect(questCardTargetLabel(null, 'en')).toBeNull();
    expect(questCardTargetLabel('   ', 'en')).toBeNull();
    expect(questCardTargetLabel('2026-11-20', 'en')).toBe(
      'Target 20 November 2026',
    );

    const short = questFixture({
      slug: 'short',
      name: 'Short title',
      targetDate: null,
    });
    const long = questFixture({
      slug: 'long',
      name: 'A very long quest title that must wrap inside the card instead of being clipped at the edge of a narrow column',
      targetDate: '2026-11-20',
      leadName: 'Grace Hopper',
    });
    render(
      <div className={QUEST_LIST_GRID_CLASS} data-testid="quest-list-grid">
        <QuestCard quest={short} href="/short" />
        <QuestCard quest={long} href="/long" />
      </div>,
    );
    const grid = screen.getByTestId('quest-list-grid');
    expect(grid.className).toContain('grid-cols-1');
    expect(grid.className).toContain('md:grid-cols-2');
    expect(grid.className).toContain('[grid-auto-rows:1fr]');
    const shortCard = screen.getByTestId('quest-card-short');
    const longCard = screen.getByTestId('quest-card-long');
    expect(shortCard.className).toContain('h-full');
    expect(longCard.className).toContain('h-full');
    expect(shortCard.className).toContain('min-w-0');
    expect(shortCard.querySelector('h2')).toBeTruthy();
    expect(shortCard.querySelector('h2')?.className).not.toContain('truncate');
    expect(shortCard.querySelector('h2')?.className).toContain('line-clamp-2');
    expect(shortCard.querySelector('h2')?.className).toContain('h-[2lh]');
    expect(longCard.querySelector('h2')?.className).toContain('break-words');
    expect(screen.queryByText(/Target\s*[—–-]\s*$/)).toBeNull();
    const missingTarget = screen.getByTestId('quest-card-target-short');
    expect(missingTarget.textContent).toBe('');
    expect(missingTarget.className).toContain('h-5');
    expect(screen.getByTestId('quest-card-target-long').textContent).toBe(
      'Target 20 November 2026',
    );
    expect(shortCard.textContent).not.toContain('Target');
    expect(within(shortCard).getByText('questStatus.active')).toBeTruthy();
  });

  it('reserves the same slots so lead, progress, and footer line up', () => {
    const short = questFixture({
      slug: 'short',
      name: 'Short',
      goal: '',
      targetDate: null,
      leadName: 'Ada Lovelace',
    });
    const long = questFixture({
      slug: 'long',
      name: 'A very long quest title that wraps onto a second line inside a narrow card column',
      goal: 'One sentence.\n\nA second paragraph that is long enough to need the reserved description lines on every card.',
      targetDate: '2026-12-11',
      leadName: 'Vlad Hramtsov',
    });
    render(
      <div className={QUEST_LIST_GRID_CLASS}>
        <QuestCard quest={short} href="/short" />
        <QuestCard quest={long} href="/long" />
      </div>,
    );

    for (const slug of ['short', 'long']) {
      const card = screen.getByTestId(`quest-card-${slug}`);
      expect(card.className).toContain('flex-col');
      const title = screen.getByTestId(`quest-card-title-${slug}`);
      const goal = screen.getByTestId(`quest-card-goal-${slug}`);
      const lead = screen.getByTestId(`quest-card-lead-${slug}`);
      const target = screen.getByTestId(`quest-card-target-${slug}`);
      const progress = screen.getByTestId(`quest-card-progress-${slug}`);
      const footer = screen.getByTestId(`quest-card-footer-${slug}`);
      expect(title.className).toContain('h-[2lh]');
      expect(goal.className).toContain('line-clamp-2');
      expect(goal.className).toContain('h-[2lh]');
      expect(lead.className).toContain('h-5');
      expect(target.className).toContain('h-5');
      expect(footer.className).toContain('mt-auto');
      expect(follows(title, goal)).toBe(true);
      expect(follows(goal, lead)).toBe(true);
      expect(follows(lead, target)).toBe(true);
      expect(follows(target, progress)).toBe(true);
      expect(follows(progress, footer)).toBe(true);
    }
    expect(screen.getByTestId('quest-card-goal-short').textContent).toBe('');
    expect(screen.getByTestId('quest-card-goal-long').textContent).toContain(
      'second paragraph',
    );
  });

  it('keeps italic and brackets after a second save', () => {
    const typed = 'Verify editing of an existing quest. [QA] *x* _x_ # x';
    const stored = storedQuestRichText(typed);
    const reopened = storedQuestRichText(stored);
    render(<QuestSectionMarkdown markdown={reopened} />);
    expect(document.body.textContent).toContain(
      'Verify editing of an existing quest. [QA] x x # x',
    );
    expect(document.body.textContent).not.toContain('\\');
    expect(document.body.textContent).not.toContain('*x*');
    expect(document.body.textContent).not.toContain('_x_');
    expect(document.querySelectorAll('em')).toHaveLength(2);
    expect(stored).toBe(reopened);
  });

  it('shows a saved bracket escape as the typed characters', () => {
    const goal = 'Verify editing of an existing quest. \\[QA\\]';
    render(
      <>
        <QuestSectionMarkdown markdown={goal} />
        <QuestCard
          quest={questFixture({
            slug: 'qa',
            name: 'QA',
            goal,
          })}
          href="/qa"
        />
      </>,
    );
    const preview = screen.getByTestId('quest-card-qa');
    expect(preview.textContent).toContain(
      'Verify editing of an existing quest. [QA]',
    );
    expect(preview.textContent).not.toContain('\\');
    expect(document.body.textContent).toContain(
      'Verify editing of an existing quest. [QA]',
    );
    expect(document.body.textContent).not.toContain('\\');
  });

  it('shows the lead profile photo and falls back to the initial', () => {
    const restore = withLoadedAvatars();
    try {
      const member = {
        id: 3,
        questId: 1,
        personId: 9,
        memberName: 'Vlad Hramtsov',
        memberAvatarUrl: 'https://cdn.example/vlad.png',
        roleLabel: 'Lead',
        responsibilities: [],
        order: 0,
        isLead: true,
      };
      render(
        <>
          <QuestCard
            quest={questFixture({
              slug: 'photo',
              name: 'With photo',
              leadName: 'Vlad Hramtsov',
              leadPersonId: 9,
              members: [member],
            })}
            href="/photo"
          />
          <QuestCard
            quest={questFixture({
              slug: 'stored',
              name: 'Stored photo',
              leadName: 'Vlad Hramtsov',
              leadAvatarUrl: 'https://cdn.example/stored.png',
            })}
            href="/stored"
          />
          <QuestCard
            quest={questFixture({
              slug: 'roster',
              name: 'Roster photo',
              leadName: 'Ada Lovelace',
              leadPersonId: 8,
            })}
            href="/roster"
            spaceMembers={[
              {
                personId: 8,
                name: 'Ada Lovelace',
                avatarUrl: 'https://cdn.example/ada.png',
                nickname: null,
                person: { id: 8 },
              } as QuestSpaceMember,
            ]}
          />
          <QuestCard
            quest={questFixture({
              slug: 'initial',
              name: 'No photo',
              leadName: 'Vlad Hramtsov',
              leadAvatarUrl: null,
              members: [],
            })}
            href="/initial"
          />
        </>,
      );
      expect(
        within(screen.getByTestId('quest-card-photo'))
          .getByRole('img', { name: "Vlad Hramtsov's avatar" })
          .getAttribute('src'),
      ).toBe('https://cdn.example/vlad.png');
      expect(
        within(screen.getByTestId('quest-card-stored'))
          .getByRole('img', { name: "Vlad Hramtsov's avatar" })
          .getAttribute('src'),
      ).toBe('https://cdn.example/stored.png');
      expect(
        within(screen.getByTestId('quest-card-roster'))
          .getByRole('img', { name: "Ada Lovelace's avatar" })
          .getAttribute('src'),
      ).toBe('https://cdn.example/ada.png');
      const initial = screen.getByTestId('quest-card-initial');
      expect(initial.querySelector('img')).toBeNull();
      expect(initial.querySelector('span.grid')?.textContent).toBe('V');
    } finally {
      restore();
    }
  });

  it('shows Completed without a health tag, and Rejected instead of Proposed', () => {
    render(
      <>
        <QuestCard
          quest={questFixture({
            slug: 'done',
            name: 'Done quest',
            status: 'completed',
            health: {
              state: 'off_track',
              marker: 12,
              summary: 'Shipped',
              updatesThisWeek: 0,
              lastUpdateAt: null,
              generatedAt: null,
              daysToTarget: null,
            },
          })}
          href="/done"
        />
        <QuestCard
          quest={questFixture({
            slug: 'voted-down',
            name: 'Voted down',
            status: 'proposed',
            proposalStatus: 'rejected',
          })}
          href="/voted-down"
        />
        <QuestCard
          quest={questFixture({
            slug: 'still-open',
            name: 'Still open',
            status: 'proposed',
            proposalStatus: 'onVoting',
          })}
          href="/still-open"
        />
      </>,
    );

    const done = screen.getByTestId('quest-card-done');
    expect(done.textContent).toContain('questStatus.completed');
    expect(done.textContent).not.toMatch(
      /On track|Off track|At risk|Not started/,
    );

    const rejected = screen.getByTestId('quest-card-voted-down');
    expect(rejected.textContent).toContain('questStatus.rejected');
    expect(rejected.textContent).toContain('proposal rejected');
    expect(rejected.textContent).not.toContain('questStatus.proposed');
    expect(rejected.textContent).not.toContain('waiting for votes');
    expect(rejected.textContent).not.toMatch(/On track|Off track|Not started/);

    const open = screen.getByTestId('quest-card-still-open');
    expect(open.textContent).toContain('questStatus.proposed');
    expect(open.textContent).toContain('Not started');
  });
});

function withLoadedAvatars() {
  const Original = window.Image;
  class LoadedImage {
    complete = false;
    naturalWidth = 0;
    private currentSrc = '';
    set src(value: string) {
      this.currentSrc = value;
      this.complete = true;
      this.naturalWidth = 8;
    }
    get src() {
      return this.currentSrc;
    }
    addEventListener() {}
    removeEventListener() {}
  }
  window.Image = LoadedImage as unknown as typeof Image;
  return () => {
    window.Image = Original;
  };
}
