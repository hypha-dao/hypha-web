'use client';

import {
  QUEST_TASK_TYPES,
  type QuestTaskType,
} from '@hypha-platform/core/client';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@hypha-platform/ui';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PersonAvatar } from '../../people/components/person-avatar';
import type { QuestSpaceMember } from '../hooks/use-space-quests';
import { QuestTaskTypeTag } from './quest-task-chrome';
import type { EditableQuestMilestone } from './quest-section-edit-modals';

type DraftTask = NonNullable<EditableQuestMilestone['tasks']>[number];

function taskCountLabel(
  count: number,
  t: ReturnType<typeof useTranslations<'SpaceQuests'>>,
): string {
  if (count <= 0) return t('tasks.noTasks');
  if (count === 1) return t('tasks.oneTask');
  return t('tasks.manyTasks', { count });
}

export function QuestDraftMilestoneTasks({
  tasks,
  spaceMembers,
  onChange,
}: {
  tasks: readonly DraftTask[];
  spaceMembers: readonly QuestSpaceMember[];
  onChange: (next: DraftTask[]) => void;
}) {
  const t = useTranslations('SpaceQuests');
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<QuestTaskType>('engineering');
  const [assigneeId, setAssigneeId] = useState<string>('none');

  const addTask = () => {
    const nextTitle = title.trim();
    if (!nextTitle || tasks.length >= 50) return;
    const assignee =
      assigneeId === 'none'
        ? null
        : spaceMembers.find(
            (member) => String(member.personId) === assigneeId,
          ) ?? null;
    onChange([
      ...tasks,
      {
        title: nextTitle,
        type,
        assigneePersonId: assignee?.personId ?? null,
        assigneeName: assignee?.name ?? null,
        assigneeAvatarUrl: assignee?.avatarUrl ?? null,
      },
    ]);
    setTitle('');
    setType('engineering');
    setAssigneeId('none');
    setAdding(false);
  };

  return (
    <div
      className="space-y-2.5"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <p className="text-[11px] text-neutral-11">
        {taskCountLabel(tasks.length, t)}
      </p>
      {tasks.map((task, index) => (
        <div
          key={`${task.title}-${index}`}
          className="flex items-center gap-3 border border-border bg-background px-3 py-2.5"
          data-testid={`draft-milestone-task-${index}`}
        >
          <span className="min-w-0 flex-1 truncate text-2 font-medium leading-relaxed text-foreground">
            {task.title}
          </span>
          <QuestTaskTypeTag type={task.type ?? 'engineering'} />
          {task.assigneeName ? (
            <PersonAvatar
              size="sm"
              shape="circle"
              showPresence={false}
              avatarSrc={task.assigneeAvatarUrl ?? undefined}
              userName={task.assigneeName}
              personId={task.assigneePersonId ?? undefined}
            />
          ) : null}
          <Button
            type="button"
            variant="ghost"
            colorVariant="neutral"
            size="icon"
            className="size-7 min-h-7 min-w-7"
            aria-label={t('tasks.removeAssignee', { name: task.title })}
            onClick={() =>
              onChange(tasks.filter((_, taskIndex) => taskIndex !== index))
            }
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ))}
      {adding ? (
        <div className="space-y-2.5 border border-dashed border-border p-3">
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t('tasks.title')}
            maxLength={160}
            autoFocus
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              addTask();
            }}
            data-testid="draft-milestone-task-title"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={type}
              onValueChange={(value) => setType(value as QuestTaskType)}
            >
              <SelectTrigger className="w-36 rounded-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {QUEST_TASK_TYPES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(`tasks.type.${item}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={assigneeId} onValueChange={setAssigneeId}>
              <SelectTrigger className="w-40 rounded-none">
                <SelectValue placeholder={t('tasks.assign')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t('tasks.assign')}</SelectItem>
                {spaceMembers.map((member) => (
                  <SelectItem
                    key={member.personId}
                    value={String(member.personId)}
                  >
                    {member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-[11px] text-neutral-11">
              {t('tasks.enterToAdd')}
            </span>
          </div>
        </div>
      ) : tasks.length >= 50 ? null : (
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          className="w-full justify-start border-dashed"
          onClick={() => setAdding(true)}
          data-testid="draft-milestone-add-task"
        >
          {t('tasks.addTask')}
        </Button>
      )}
    </div>
  );
}
