'use client';

import {
  QUEST_TASK_STATUSES,
  QUEST_TASK_TYPES,
  type QuestMilestoneRecord,
  type QuestTaskStatus,
  type QuestTaskType,
} from '@hypha-platform/core/client';
import {
  Button,
  COMPACT_EDITOR_TOOLBAR_BUTTON_CLASS,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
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
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { PersonAvatar } from '../../people/components/person-avatar';
import type { QuestSpaceMember } from '../hooks/use-space-quests';
import { storedQuestRichText } from '../utils/quest-rich-text';

const LABEL_CLASS =
  'text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11';

const PORTED_LAYER_SELECTOR =
  '[data-radix-popper-content-wrapper], [data-radix-select-content], [data-new-task-assignee-picker], [role="listbox"]';

export function keepPortaledLayerOpen(event: {
  target: EventTarget | null;
  preventDefault: () => void;
}) {
  const target = event.target;
  if (target instanceof Element && target.closest(PORTED_LAYER_SELECTOR)) {
    event.preventDefault();
  }
}

export function moveAssigneeHighlight(
  current: number,
  count: number,
  delta: number,
): number {
  if (count <= 0) return 0;
  return (current + delta + count) % count;
}

export function selectAssigneeOnPointerType(
  pointerType: string | undefined,
): boolean {
  return (pointerType ?? 'mouse') === 'mouse';
}

export function assigneePickerListKeyAction(
  key: string,
  highlightIndex: number,
  itemCount: number,
): { highlightIndex: number; select: boolean; close: boolean } | null {
  if (key === 'ArrowDown') {
    return {
      highlightIndex: moveAssigneeHighlight(highlightIndex, itemCount, 1),
      select: false,
      close: false,
    };
  }
  if (key === 'ArrowUp') {
    return {
      highlightIndex: moveAssigneeHighlight(highlightIndex, itemCount, -1),
      select: false,
      close: false,
    };
  }
  if (key === 'Enter') {
    return { highlightIndex, select: itemCount > 0, close: false };
  }
  if (key === 'Escape') {
    return { highlightIndex, select: false, close: true };
  }
  return null;
}

export type NewQuestTaskDraft = {
  title: string;
  description: string;
  milestoneId: number;
  status: QuestTaskStatus;
  type: QuestTaskType;
  assigneeIds: number[];
};

export function NewQuestTaskModal({
  open,
  onOpenChange,
  questName,
  spaceName,
  milestones,
  spaceMembers,
  initialMilestoneId,
  initialStatus = 'todo',
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  questName: string;
  spaceName: string;
  milestones: readonly QuestMilestoneRecord[];
  spaceMembers: readonly QuestSpaceMember[];
  initialMilestoneId?: number | null;
  initialStatus?: QuestTaskStatus;
  onCreate: (draft: NewQuestTaskDraft) => Promise<void> | void;
}) {
  const t = useTranslations('SpaceQuests');
  const defaultMilestoneId = initialMilestoneId ?? milestones[0]?.id ?? 0;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [milestoneId, setMilestoneId] = useState(defaultMilestoneId);
  const [status, setStatus] = useState<QuestTaskStatus>(initialStatus);
  const [type, setType] = useState<QuestTaskType>('engineering');
  const [assigneeIds, setAssigneeIds] = useState<number[]>([]);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberOpen, setMemberOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [dialogHost, setDialogHost] = useState<HTMLElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setDescription('');
    setMilestoneId(initialMilestoneId ?? milestones[0]?.id ?? 0);
    setStatus(initialStatus);
    setType('engineering');
    setAssigneeIds([]);
    setMemberQuery('');
    setMemberOpen(false);
    setHighlightIndex(0);
    setAttempted(false);
    setSaving(false);
    setSubmitError(null);
  }, [initialMilestoneId, initialStatus, milestones, open]);

  const titleError = attempted && !title.trim();
  const milestoneError = attempted && !(milestoneId > 0);
  const selectedMembers = useMemo(
    () =>
      spaceMembers.filter((member) => assigneeIds.includes(member.personId)),
    [assigneeIds, spaceMembers],
  );
  const filteredMembers = useMemo(() => {
    const query = memberQuery.trim().toLowerCase();
    return spaceMembers.filter((member) => {
      if (assigneeIds.includes(member.personId)) return false;
      if (!query) return true;
      return member.name.toLowerCase().includes(query);
    });
  }, [assigneeIds, memberQuery, spaceMembers]);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const restoreTriggerFocusRef = useRef(false);

  const closePicker = (restoreFocus: boolean) => {
    restoreTriggerFocusRef.current = restoreFocus;
    setMemberOpen(false);
    setMemberQuery('');
    setHighlightIndex(0);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const selectMember = (member: QuestSpaceMember, restoreFocus: boolean) => {
    setAssigneeIds((current) =>
      current.includes(member.personId)
        ? current
        : [...current, member.personId],
    );
    closePicker(restoreFocus);
  };

  const handlePickerKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (
      event.key === 'Enter' &&
      event.target instanceof HTMLElement &&
      event.target.closest('[role="option"]')
    ) {
      return;
    }
    const action = assigneePickerListKeyAction(
      event.key,
      highlightIndex,
      filteredMembers.length,
    );
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (action.close) {
      closePicker(true);
      return;
    }
    if (action.select) {
      const member = filteredMembers[action.highlightIndex];
      if (member) selectMember(member, true);
      return;
    }
    setHighlightIndex(action.highlightIndex);
  };

  const handleCreate = async () => {
    setAttempted(true);
    setSubmitError(null);
    if (!title.trim() || !(milestoneId > 0)) return;
    setSaving(true);
    try {
      await onCreate({
        title: title.trim(),
        description: storedQuestRichText(description),
        milestoneId,
        status,
        type,
        assigneeIds,
      });
      onOpenChange(false);
    } catch {
      setSubmitError(t('tasks.createFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={setDialogHost}
        hideCloseButton
        className="flex min-h-0 flex-col gap-0 overflow-visible p-0"
        data-testid="new-quest-task-modal"
        onPointerDownOutside={keepPortaledLayerOpen}
        onInteractOutside={keepPortaledLayerOpen}
        onFocusOutside={keepPortaledLayerOpen}
        onEscapeKeyDown={(event) => {
          if (!memberOpen) return;
          event.preventDefault();
          closePicker(true);
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="shrink-0 space-y-1.5 px-5 pb-3 pt-5">
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="font-display text-[18px] font-semibold text-foreground">
                {t('tasks.newTitle')}
              </DialogTitle>
              <Button
                type="button"
                variant="ghost"
                colorVariant="neutral"
                size="icon"
                className={COMPACT_EDITOR_TOOLBAR_BUTTON_CLASS}
                onClick={() => onOpenChange(false)}
                aria-label={t('tasks.close')}
              >
                <X className="size-4" />
              </Button>
            </div>
            <DialogDescription className="text-xs text-neutral-11">
              {questName}
            </DialogDescription>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-3">
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('tasks.title')}</span>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className={cn(titleError && 'border-error-8')}
                data-testid="new-task-title"
              />
              {titleError ? (
                <p className="text-[11px] text-error-11">
                  {t('tasks.titleRequired')}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('tasks.description')}</span>
              <RichTextEditor
                markdown={description}
                onChange={setDescription}
                className="min-h-24 border border-border"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className={LABEL_CLASS}>{t('tasks.milestone')}</span>
                <Select
                  value={milestoneId > 0 ? String(milestoneId) : ''}
                  onValueChange={(value) => setMilestoneId(Number(value))}
                >
                  <SelectTrigger
                    className={cn(
                      'rounded-none',
                      milestoneError && 'border-error-8',
                    )}
                    data-testid="new-task-milestone"
                  >
                    <SelectValue placeholder={t('tasks.milestoneRequired')} />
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
                {milestoneError ? (
                  <p className="text-[11px] text-error-11">
                    {t('tasks.milestoneRequired')}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <span className={LABEL_CLASS}>{t('tasks.status.label')}</span>
                <Select
                  value={status}
                  onValueChange={(value) => setStatus(value as QuestTaskStatus)}
                >
                  <SelectTrigger
                    className="rounded-none"
                    data-testid="new-task-status"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUEST_TASK_STATUSES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {t(`tasks.status.${item}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('tasks.type.label')}</span>
              <div className="flex flex-wrap gap-2">
                {QUEST_TASK_TYPES.map((item) => (
                  <Button
                    key={item}
                    type="button"
                    variant={type === item ? 'default' : 'outline'}
                    colorVariant="neutral"
                    aria-pressed={type === item}
                    className={cn(
                      type === item &&
                        'bg-foreground text-background hover:bg-foreground/90',
                    )}
                    onClick={() => setType(item)}
                  >
                    {t(`tasks.type.${item}`)}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('tasks.assignees')}</span>
              <div className="flex flex-wrap gap-2">
                {selectedMembers.map((member) => (
                  <span
                    key={member.personId}
                    className="inline-flex items-center gap-2 border border-border bg-background px-2 py-1.5 text-2"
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
                    <Button
                      type="button"
                      variant="ghost"
                      colorVariant="neutral"
                      size="icon"
                      className={COMPACT_EDITOR_TOOLBAR_BUTTON_CLASS}
                      onClick={() =>
                        setAssigneeIds((current) =>
                          current.filter((id) => id !== member.personId),
                        )
                      }
                      aria-label={t('tasks.removeAssignee', {
                        name: member.name,
                      })}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </span>
                ))}
              </div>
              <Popover
                modal={false}
                open={memberOpen}
                onOpenChange={(next) => {
                  if (next) {
                    restoreTriggerFocusRef.current = false;
                    setMemberOpen(true);
                    setHighlightIndex(0);
                    return;
                  }
                  closePicker(restoreTriggerFocusRef.current);
                }}
              >
                <PopoverTrigger asChild>
                  <Button
                    ref={triggerRef}
                    type="button"
                    variant="outline"
                    colorVariant="neutral"
                    data-testid="new-task-search-members"
                  >
                    {t('tasks.searchMembers')}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  container={dialogHost ?? undefined}
                  collisionBoundary={dialogHost ?? undefined}
                  collisionPadding={12}
                  side="top"
                  align="start"
                  className="w-72 rounded-none p-3"
                  data-new-task-assignee-picker=""
                  data-testid="new-task-assignee-picker"
                  onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    const root = event.currentTarget as HTMLElement;
                    root.querySelector<HTMLInputElement>('input')?.focus();
                  }}
                  onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    if (restoreTriggerFocusRef.current) {
                      triggerRef.current?.focus();
                    }
                    restoreTriggerFocusRef.current = false;
                  }}
                  onEscapeKeyDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    closePicker(true);
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  onKeyDown={handlePickerKeyDown}
                >
                  <p className="px-1 pb-2 text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11">
                    {t('tasks.membersOf', { space: spaceName })}
                  </p>
                  <Input
                    value={memberQuery}
                    onChange={(event) => {
                      setMemberQuery(event.target.value);
                      setHighlightIndex(0);
                    }}
                    placeholder={t('tasks.searchMembers')}
                    data-testid="new-task-assignee-search"
                    onKeyDown={handlePickerKeyDown}
                  />
                  <div
                    className="mt-2 max-h-48 overflow-y-auto"
                    role="listbox"
                    aria-label={t('tasks.membersOf', { space: spaceName })}
                  >
                    {filteredMembers.map((member, index) => (
                      <button
                        key={member.personId}
                        type="button"
                        role="option"
                        aria-selected={index === highlightIndex}
                        className={cn(
                          'flex w-full items-center gap-2 px-2 py-2 text-left text-2 hover:bg-foreground/5',
                          index === highlightIndex && 'bg-foreground/5',
                        )}
                        data-testid={`new-task-assignee-${member.personId}`}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          if (!selectAssigneeOnPointerType(event.pointerType)) {
                            return;
                          }
                          event.preventDefault();
                          selectMember(member, false);
                        }}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          selectMember(member, false);
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' && event.key !== ' ') {
                            return;
                          }
                          event.preventDefault();
                          event.stopPropagation();
                          selectMember(member, true);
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
                  <p className="px-1 pt-2 text-[11px] text-neutral-11">
                    {t('tasks.assigneeHelper', { space: spaceName })}
                  </p>
                </PopoverContent>
              </Popover>
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
            {submitError ? (
              <p className="mr-auto text-[12px] text-error-11">{submitError}</p>
            ) : null}
            <Button
              type="button"
              variant="outline"
              colorVariant="neutral"
              onClick={() => onOpenChange(false)}
            >
              {t('tasks.cancel')}
            </Button>
            <Button
              type="button"
              colorVariant="neutral"
              className="bg-foreground text-background hover:bg-foreground/90"
              data-space-primary=""
              disabled={saving}
              onClick={() => void handleCreate()}
              data-testid="new-task-create"
            >
              {t('tasks.create')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
