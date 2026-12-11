'use client';

import {
  QUEST_TASK_STATUSES,
  QUEST_TASK_TYPES,
  formatQuestCalendarDate,
  type QuestMilestoneRecord,
  type QuestTaskRecord,
  type QuestTaskStatus,
  type QuestTaskType,
} from '@hypha-platform/core/client';
import {
  Button,
  Checkbox,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RichTextEditor,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { PersonAvatar } from '../../people/components/person-avatar';
import type { QuestSpaceMember } from '../hooks/use-space-quests';
import { QuestSectionMarkdown } from './quest-section-markdown';
import { QuestTaskStatusBadge, QuestTaskTypeTag } from './quest-task-chrome';
import { formatRelativeTimeShort } from './space-quests-section';
import { storedQuestRichText } from '../utils/quest-rich-text';

const LABEL_CLASS =
  'text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11';
const CARD_CLASS = 'border border-border bg-background p-5';

type ChecklistDraftItem = {
  id?: number;
  text: string;
  done: boolean;
  order?: number;
};

function translatedTaskStatus(
  t: ReturnType<typeof useTranslations<'SpaceQuests'>>,
  status: string | null | undefined,
): string {
  if (
    status === 'todo' ||
    status === 'in_progress' ||
    status === 'in_review' ||
    status === 'done'
  ) {
    return t(`tasks.status.${status}`);
  }
  return t('tasks.status.label');
}

function activitySentence(
  activity: QuestTaskRecord['activity'][number],
  t: ReturnType<typeof useTranslations<'SpaceQuests'>>,
): string {
  if (activity.kind === 'assigned') {
    return t('tasks.activityAssigned', {
      actor: activity.actorName,
      member: activity.assigneeName || t('tasks.aMember'),
    });
  }
  if (activity.kind === 'status_changed') {
    return t('tasks.activityMoved', {
      actor: activity.actorName,
      from: translatedTaskStatus(t, activity.from),
      to: translatedTaskStatus(t, activity.to),
    });
  }
  return t('tasks.activityCreated', {
    actor: activity.actorName,
    milestone: activity.to || '',
  });
}

export function QuestTaskDetail({
  task,
  questName,
  locale,
  milestones,
  spaceMembers,
  canEdit,
  boardHref,
  breadcrumb,
  leadPersonId,
  onPatch,
}: {
  task: QuestTaskRecord;
  questName: string;
  locale: string;
  milestones: readonly QuestMilestoneRecord[];
  spaceMembers: readonly QuestSpaceMember[];
  canEdit: boolean;
  boardHref: string;
  breadcrumb: { space: string; quest: string };
  leadPersonId?: number | null;
  onPatch: (patch: {
    title?: string;
    description?: string;
    milestoneId?: number;
    status?: QuestTaskStatus;
    type?: QuestTaskType;
    assigneeIds?: number[];
    checklist?: Array<{
      id?: number;
      text: string;
      done: boolean;
      order?: number;
    }>;
  }) => Promise<QuestTaskRecord | void>;
}) {
  const t = useTranslations('SpaceQuests');
  const taskRef = useRef(task);
  taskRef.current = task;
  const writeChainRef = useRef(Promise.resolve());
  const pendingEditsRef = useRef(0);
  const [checklist, setChecklist] = useState<ChecklistDraftItem[]>(
    task.checklist,
  );
  const [assignees, setAssignees] = useState(task.assignees);
  const [assigneeIds, setAssigneeIds] = useState(task.assigneeIds);
  const checklistRef = useRef(checklist);
  checklistRef.current = checklist;
  const assigneesRef = useRef(assignees);
  assigneesRef.current = assignees;
  const assigneeIdsRef = useRef(assigneeIds);
  assigneeIdsRef.current = assigneeIds;
  const [saveError, setSaveError] = useState<string | null>(null);
  const runPatch = (
    build: (latest: QuestTaskRecord) => Parameters<typeof onPatch>[0],
    restore?: () => void,
  ) => {
    const next = writeChainRef.current.then(async () => {
      pendingEditsRef.current += 1;
      try {
        const latest: QuestTaskRecord = {
          ...taskRef.current,
          checklist: checklistRef.current as QuestTaskRecord['checklist'],
          assignees: assigneesRef.current,
          assigneeIds: assigneeIdsRef.current,
        };
        const updated = await onPatch(build(latest));
        if (updated) taskRef.current = updated;
        setSaveError(null);
      } catch (error) {
        restore?.();
        setSaveError(t('tasks.saveFailed'));
        throw error;
      } finally {
        pendingEditsRef.current -= 1;
        if (pendingEditsRef.current === 0) {
          const synced = taskRef.current;
          setChecklist(synced.checklist);
          setAssignees(synced.assignees);
          setAssigneeIds(synced.assigneeIds);
        }
      }
    });
    writeChainRef.current = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  useEffect(() => {
    if (pendingEditsRef.current > 0) return;
    setChecklist(task.checklist);
    setAssignees(task.assignees);
    setAssigneeIds(task.assigneeIds);
  }, [task]);
  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState(task.description);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [savingDescription, setSavingDescription] = useState(false);
  const [newItem, setNewItem] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignQuery, setAssignQuery] = useState('');
  const createdDate = formatQuestCalendarDate(
    task.createdAt.slice(0, 10),
    locale,
  );
  const checklistDone = checklist.filter((item) => item.done).length;
  const unassigned = spaceMembers.filter(
    (member) => !assigneeIds.includes(member.personId),
  );
  const filteredUnassigned = unassigned.filter((member) =>
    assignQuery.trim()
      ? member.name.toLowerCase().includes(assignQuery.trim().toLowerCase())
      : true,
  );

  const createdBy = task.createdByName || t('tasks.someone');

  return (
    <div className="space-y-4" data-testid="quest-task-detail">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href={boardHref}
          className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-11 hover:text-foreground"
          data-testid="back-to-task-board"
        >
          ← {t('tasks.backToBoard')}
        </Link>
      </div>
      <nav
        className="text-[12px] text-neutral-11"
        aria-label="Breadcrumb"
        data-testid="quest-task-breadcrumb"
      >
        {breadcrumb.space} / {t('title')} / {breadcrumb.quest} /{' '}
        {t('tasks.tab')} / {task.title}
      </nav>
      <header className="space-y-1">
        <h2 className="m-0 text-balance text-[22px] font-medium leading-[1.2] tracking-[-0.02em] text-foreground [font-family:var(--font-family-heading)] sm:text-[24px]">
          {task.title}
        </h2>
        <p className="text-[12px] text-neutral-11">
          {t('tasks.createdByOn', { name: createdBy, date: createdDate })}{' '}
          {t('tasks.updatedRelative', {
            when: formatRelativeTimeShort(task.updatedAt),
          })}
        </p>
        {saveError ? (
          <p className="text-[12px] text-error-11" role="alert">
            {saveError}
          </p>
        ) : null}
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-5">
          <section className={CARD_CLASS}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className={LABEL_CLASS}>{t('tasks.description')}</h3>
              {canEdit ? (
                <button
                  type="button"
                  className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-11 hover:text-foreground"
                  onClick={() => {
                    setDescriptionDraft(task.description);
                    setEditingDescription((current) => !current);
                  }}
                >
                  {t('tasks.edit')}
                </button>
              ) : null}
            </div>
            {editingDescription && canEdit ? (
              <div className="space-y-2">
                <RichTextEditor
                  markdown={descriptionDraft}
                  onChange={setDescriptionDraft}
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    colorVariant="neutral"
                    onClick={() => setEditingDescription(false)}
                  >
                    {t('tasks.cancel')}
                  </Button>
                  <Button
                    type="button"
                    disabled={savingDescription}
                    onClick={() => {
                      void (async () => {
                        setSavingDescription(true);
                        setDescriptionError(null);
                        try {
                          await runPatch(() => ({
                            description: storedQuestRichText(descriptionDraft),
                          }));
                          setEditingDescription(false);
                        } catch {
                          setDescriptionError(t('tasks.saveFailed'));
                        } finally {
                          setSavingDescription(false);
                        }
                      })();
                    }}
                  >
                    {t('tasks.save')}
                  </Button>
                </div>
                {descriptionError ? (
                  <p className="text-[12px] text-error-11">
                    {descriptionError}
                  </p>
                ) : null}
              </div>
            ) : (
              <QuestSectionMarkdown
                markdown={task.description}
                empty=""
                variant="body"
              />
            )}
          </section>

          <section className={CARD_CLASS}>
            <h3 className={LABEL_CLASS}>
              {t('tasks.checklist')} {checklistDone} {t('tasks.of')}{' '}
              {checklist.length}
            </h3>
            <div className="mt-3 space-y-2">
              {checklist.map((item, index) => (
                <label
                  key={item.id ?? `new-${index}-${item.text}`}
                  className={cn(
                    'flex items-start gap-2 text-[13px]',
                    item.done && 'text-neutral-11 line-through',
                  )}
                >
                  <Checkbox
                    checked={item.done}
                    disabled={!canEdit}
                    onCheckedChange={(checked) => {
                      if (!canEdit) return;
                      const previous = checklist;
                      const nextChecklist = checklist.map((row) =>
                        row.id === item.id
                          ? { ...row, done: checked === true }
                          : row,
                      );
                      setChecklist(nextChecklist);
                      void runPatch(
                        () => ({ checklist: nextChecklist }),
                        () => setChecklist(previous),
                      );
                    }}
                  />
                  <span className="min-w-0 break-words">{item.text}</span>
                </label>
              ))}
              {canEdit ? (
                <div className="flex items-center gap-2">
                  <Input
                    value={newItem}
                    onChange={(event) => setNewItem(event.target.value)}
                    placeholder={t('tasks.addItem')}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') return;
                      event.preventDefault();
                      const text = newItem.trim();
                      if (!text) return;
                      const previous = checklist;
                      const nextChecklist = [
                        ...checklist,
                        {
                          text,
                          done: false,
                          order: checklist.length + 1,
                        },
                      ];
                      setChecklist(nextChecklist);
                      setNewItem('');
                      void runPatch(
                        () => ({ checklist: nextChecklist }),
                        () => setChecklist(previous),
                      );
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    colorVariant="neutral"
                    className="rounded-none"
                    onClick={() => {
                      const text = newItem.trim();
                      if (!text) return;
                      const previous = checklist;
                      const nextChecklist = [
                        ...checklist,
                        {
                          text,
                          done: false,
                          order: checklist.length + 1,
                        },
                      ];
                      setChecklist(nextChecklist);
                      setNewItem('');
                      void runPatch(
                        () => ({ checklist: nextChecklist }),
                        () => setChecklist(previous),
                      );
                    }}
                  >
                    <Plus className="size-4" />
                    {t('tasks.addItem')}
                  </Button>
                </div>
              ) : null}
            </div>
          </section>

          <section className={CARD_CLASS}>
            <h3 className={LABEL_CLASS}>{t('tasks.activity')}</h3>
            <div className="mt-3 space-y-3">
              {task.activity.map((item) => (
                <div key={item.id} className="flex items-start gap-2">
                  <PersonAvatar
                    size="sm"
                    shape="square"
                    showPresence={false}
                    avatarSrc={item.actorAvatarUrl ?? undefined}
                    userName={item.actorName}
                    personId={item.actorId ?? undefined}
                  />
                  <div className="min-w-0">
                    <p className="text-[13px] text-foreground">
                      {activitySentence(item, t)}
                    </p>
                    <p className="text-[11px] text-neutral-11">
                      {formatRelativeTimeShort(item.createdAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className={CARD_CLASS} data-testid="quest-task-sidebar">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('tasks.status.label')}</span>
              {canEdit ? (
                <Select
                  value={task.status}
                  onValueChange={(value) =>
                    void runPatch(() => ({
                      status: value as QuestTaskStatus,
                    }))
                  }
                >
                  <SelectTrigger className="rounded-none">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUEST_TASK_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {t(`tasks.status.${status}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <QuestTaskStatusBadge status={task.status} />
              )}
            </div>
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('tasks.milestone')}</span>
              {canEdit ? (
                <Select
                  value={String(task.milestoneId)}
                  onValueChange={(value) =>
                    void runPatch(() => ({ milestoneId: Number(value) }))
                  }
                >
                  <SelectTrigger className="rounded-none">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {milestones.map((milestone) => (
                      <SelectItem
                        key={milestone.id}
                        value={String(milestone.id)}
                      >
                        M{milestone.order} · {milestone.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-[13px]">
                  {milestones.find((item) => item.id === task.milestoneId)
                    ? `M${
                        milestones.find((item) => item.id === task.milestoneId)
                          ?.order
                      } · ${
                        milestones.find((item) => item.id === task.milestoneId)
                          ?.name
                      }`
                    : '—'}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('tasks.type.label')}</span>
              {canEdit ? (
                <Select
                  value={task.type}
                  onValueChange={(value) =>
                    void runPatch(() => ({ type: value as QuestTaskType }))
                  }
                >
                  <SelectTrigger className="rounded-none">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUEST_TASK_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {t(`tasks.type.${type}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <QuestTaskTypeTag type={task.type} />
              )}
            </div>
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('tasks.assignees')}</span>
              <div className="space-y-2">
                {assignees.map((assignee) => (
                  <div
                    key={assignee.personId}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <PersonAvatar
                        size="sm"
                        shape="square"
                        showPresence={false}
                        avatarSrc={assignee.avatarUrl ?? undefined}
                        userName={assignee.name}
                        personId={assignee.personId}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium">
                          {assignee.name}
                        </span>
                        <span className="block text-[11px] text-neutral-11">
                          {leadPersonId && assignee.personId === leadPersonId
                            ? t('tasks.questLead')
                            : t('tasks.spaceMember')}
                        </span>
                      </span>
                    </span>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => {
                          const previousAssignees = assignees;
                          const previousIds = assigneeIds;
                          const nextIds = assigneeIds.filter(
                            (id) => id !== assignee.personId,
                          );
                          setAssignees(
                            assignees.filter(
                              (row) => row.personId !== assignee.personId,
                            ),
                          );
                          setAssigneeIds(nextIds);
                          void runPatch(
                            () => ({ assigneeIds: nextIds }),
                            () => {
                              setAssignees(previousAssignees);
                              setAssigneeIds(previousIds);
                            },
                          );
                        }}
                        aria-label={t('tasks.removeAssignee', {
                          name: assignee.name,
                        })}
                      >
                        <X className="size-3.5 text-neutral-11" />
                      </button>
                    ) : null}
                  </div>
                ))}
                {canEdit ? (
                  <Popover open={assignOpen} onOpenChange={setAssignOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        colorVariant="neutral"
                        className="rounded-none"
                      >
                        <Plus className="size-3.5" />
                        {t('tasks.assignMember')}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-72 rounded-none p-2"
                      align="start"
                    >
                      <Input
                        value={assignQuery}
                        onChange={(event) => setAssignQuery(event.target.value)}
                        placeholder={t('tasks.searchMembers')}
                      />
                      <div className="mt-2 max-h-48 overflow-y-auto">
                        {filteredUnassigned.map((member) => (
                          <button
                            key={member.personId}
                            type="button"
                            className="flex w-full items-center gap-2 px-1 py-1.5 text-left text-[13px] hover:bg-foreground/5"
                            onClick={() => {
                              const previousAssignees = assignees;
                              const previousIds = assigneeIds;
                              const nextIds = [...assigneeIds, member.personId];
                              setAssignees([
                                ...assignees,
                                {
                                  personId: member.personId,
                                  name: member.name,
                                  avatarUrl: member.avatarUrl ?? null,
                                },
                              ]);
                              setAssigneeIds(nextIds);
                              setAssignOpen(false);
                              setAssignQuery('');
                              void runPatch(
                                () => ({ assigneeIds: nextIds }),
                                () => {
                                  setAssignees(previousAssignees);
                                  setAssigneeIds(previousIds);
                                },
                              );
                            }}
                          >
                            <PersonAvatar
                              size="sm"
                              shape="square"
                              showPresence={false}
                              avatarSrc={member.avatarUrl ?? undefined}
                              userName={member.name}
                              personId={member.personId}
                            />
                            {member.name}
                          </button>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                ) : null}
              </div>
            </div>
            <div className="space-y-1 border-t border-border pt-3 text-[11px] text-neutral-11">
              <p>
                {t('tasks.questLabel')}: {questName}
              </p>
              <p>
                {t('tasks.createdLine', { date: createdDate, name: createdBy })}
              </p>
              <p>
                {t('tasks.updatedLine', {
                  when: formatRelativeTimeShort(task.updatedAt),
                })}
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
