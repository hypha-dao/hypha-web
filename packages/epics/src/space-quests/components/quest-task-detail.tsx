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
  COMPACT_EDITOR_TOOLBAR_BUTTON_CLASS,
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
import { X } from 'lucide-react';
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
  clientKey: string;
  text: string;
  done: boolean;
  order?: number;
};

let checklistDraftSeq = 0;

function nextChecklistClientKey(): string {
  checklistDraftSeq += 1;
  return `draft:${checklistDraftSeq}`;
}

function toDraftChecklist(
  items: readonly {
    id?: number;
    text: string;
    done: boolean;
    order?: number;
  }[],
): ChecklistDraftItem[] {
  return items.map((item) => ({
    ...item,
    clientKey: item.id != null ? `id:${item.id}` : nextChecklistClientKey(),
  }));
}

function toPatchChecklist(items: readonly ChecklistDraftItem[]) {
  return items.map(({ clientKey: _clientKey, ...item }) => item);
}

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
  const [checklist, setChecklistState] = useState<ChecklistDraftItem[]>(() =>
    toDraftChecklist(task.checklist),
  );
  const [assignees, setAssigneesState] = useState(task.assignees);
  const [assigneeIds, setAssigneeIdsState] = useState(task.assigneeIds);
  const checklistRef = useRef(checklist);
  checklistRef.current = checklist;
  const checklistEditSeqRef = useRef<Record<string, number>>({});
  const assigneesRef = useRef(assignees);
  assigneesRef.current = assignees;
  const assigneeIdsRef = useRef(assigneeIds);
  assigneeIdsRef.current = assigneeIds;
  const setChecklist = (next: ChecklistDraftItem[]) => {
    checklistRef.current = next;
    setChecklistState(next);
  };
  const setAssignees = (next: typeof assignees) => {
    assigneesRef.current = next;
    setAssigneesState(next);
  };
  const setAssigneeIds = (next: number[]) => {
    assigneeIdsRef.current = next;
    setAssigneeIdsState(next);
  };
  const [saveError, setSaveError] = useState<string | null>(null);
  const runPatch = (
    build: (latest: QuestTaskRecord) => Parameters<typeof onPatch>[0],
    restore?: () => void,
  ) => {
    pendingEditsRef.current += 1;
    const next = writeChainRef.current.then(async () => {
      try {
        const latest: QuestTaskRecord = {
          ...taskRef.current,
          checklist: toPatchChecklist(
            checklistRef.current,
          ) as QuestTaskRecord['checklist'],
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
          setChecklist(toDraftChecklist(synced.checklist));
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
  const queuePatch = (
    build: Parameters<typeof runPatch>[0],
    restore?: () => void,
  ) => {
    void runPatch(build, restore).catch(() => {});
  };
  useEffect(() => {
    if (pendingEditsRef.current > 0) return;
    setChecklist(toDraftChecklist(task.checklist));
    setAssignees(task.assignees);
    setAssigneeIds(task.assigneeIds);
  }, [task]);
  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState(task.description);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [savingDescription, setSavingDescription] = useState(false);
  const [newItem, setNewItemState] = useState('');
  const newItemRef = useRef(newItem);
  const setNewItem = (value: string) => {
    newItemRef.current = value;
    setNewItemState(value);
  };
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignQuery, setAssignQuery] = useState('');
  const addChecklistItem = () => {
    const text = newItemRef.current.trim();
    if (!text) return;
    setNewItem('');
    const clientKey = nextChecklistClientKey();
    const added: ChecklistDraftItem = {
      clientKey,
      text,
      done: false,
      order: checklistRef.current.length + 1,
    };
    setChecklist([...checklistRef.current, added]);
    void runPatch(
      (latest) => ({ checklist: latest.checklist }),
      () => {
        setChecklist(
          checklistRef.current.filter((row) => row.clientKey !== clientKey),
        );
      },
    ).catch(() => {
      if (!newItemRef.current.trim()) setNewItem(text);
    });
  };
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
                <Button
                  type="button"
                  variant="ghost"
                  colorVariant="neutral"
                  onClick={() => {
                    setDescriptionDraft(task.description);
                    setEditingDescription((current) => !current);
                  }}
                >
                  {t('tasks.edit')}
                </Button>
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
              {checklist.map((item) => (
                <label
                  key={item.clientKey}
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
                      const previousDone = item.done;
                      const nextDone = checked === true;
                      const clientKey = item.clientKey;
                      const seq =
                        (checklistEditSeqRef.current[clientKey] ?? 0) + 1;
                      checklistEditSeqRef.current[clientKey] = seq;
                      setChecklist(
                        checklistRef.current.map((row) =>
                          row.clientKey === clientKey
                            ? { ...row, done: nextDone }
                            : row,
                        ),
                      );
                      queuePatch(
                        (latest) => ({ checklist: latest.checklist }),
                        () => {
                          if (checklistEditSeqRef.current[clientKey] !== seq) {
                            return;
                          }
                          setChecklist(
                            checklistRef.current.map((row) =>
                              row.clientKey === clientKey
                                ? { ...row, done: previousDone }
                                : row,
                            ),
                          );
                        },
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
                      addChecklistItem();
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    colorVariant="neutral"
                    onClick={() => {
                      addChecklistItem();
                    }}
                  >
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
                    shape="circle"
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
                    queuePatch(() => ({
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
                    queuePatch(() => ({ milestoneId: Number(value) }))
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
                    queuePatch(() => ({ type: value as QuestTaskType }))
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
                        shape="circle"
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
                      <Button
                        type="button"
                        variant="ghost"
                        colorVariant="neutral"
                        size="icon"
                        className={COMPACT_EDITOR_TOOLBAR_BUTTON_CLASS}
                        onClick={() => {
                          const removed = assignee;
                          setAssignees(
                            assigneesRef.current.filter(
                              (row) => row.personId !== removed.personId,
                            ),
                          );
                          setAssigneeIds(
                            assigneeIdsRef.current.filter(
                              (id) => id !== removed.personId,
                            ),
                          );
                          queuePatch(
                            (latest) => ({
                              assigneeIds: latest.assigneeIds,
                            }),
                            () => {
                              if (
                                !assigneeIdsRef.current.includes(
                                  removed.personId,
                                )
                              ) {
                                setAssigneeIds([
                                  ...assigneeIdsRef.current,
                                  removed.personId,
                                ]);
                                setAssignees([
                                  ...assigneesRef.current,
                                  removed,
                                ]);
                              }
                            },
                          );
                        }}
                        aria-label={t('tasks.removeAssignee', {
                          name: assignee.name,
                        })}
                      >
                        <X className="size-3.5" />
                      </Button>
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
                      >
                        {t('tasks.assignMember')}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-72 rounded-none p-3"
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
                            className="flex w-full items-center gap-2 px-2 py-2 text-left text-2 hover:bg-foreground/5"
                            onClick={() => {
                              const added = {
                                personId: member.personId,
                                name: member.name,
                                avatarUrl: member.avatarUrl ?? null,
                              };
                              if (
                                !assigneeIdsRef.current.includes(added.personId)
                              ) {
                                setAssigneeIds([
                                  ...assigneeIdsRef.current,
                                  added.personId,
                                ]);
                                setAssignees([...assigneesRef.current, added]);
                              }
                              setAssignOpen(false);
                              setAssignQuery('');
                              queuePatch(
                                (latest) => ({
                                  assigneeIds: latest.assigneeIds,
                                }),
                                () => {
                                  setAssigneeIds(
                                    assigneeIdsRef.current.filter(
                                      (id) => id !== added.personId,
                                    ),
                                  );
                                  setAssignees(
                                    assigneesRef.current.filter(
                                      (row) => row.personId !== added.personId,
                                    ),
                                  );
                                },
                              );
                            }}
                          >
                            <PersonAvatar
                              size="sm"
                              shape="circle"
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
