'use client';

import {
  QUEST_DEFAULT_REWARD_TOKENS,
  QUEST_DELIVERABLE_URL_CODE,
  QUEST_DELIVERABLE_URL_MESSAGE,
  bulletsToMarkdownList,
  formatQuestCalendarDate,
  isAllowedQuestDeliverableUrl,
  parseQuestCalendarDate,
  splitMarkdownLinesToBullets,
  stripViewerYouMarker,
  type Person,
  milestoneEditorChrome,
  type QuestMilestoneStatus,
  type QuestReward,
} from '@hypha-platform/core/client';
import {
  Button,
  Combobox,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Image,
  Input,
  RichTextEditor,
} from '@hypha-platform/ui';
import {
  storedQuestPlainField,
  storedQuestRichText,
} from '../utils/quest-rich-text';
import { cn } from '@hypha-platform/ui-utils';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { personRosterDisplayLabel } from '../../common/human-chat-panel/build-space-roster-mention-candidates';
import { QuestMilestoneStatusSelect } from './quest-milestone-status-select';
import { shouldResetQuestModalDraft } from '../utils/modal-draft-reset';
import { PersonAvatar } from '../../people/components/person-avatar';
import { QuestRewardRowsEditor } from './quest-reward-tokens';

const UNASSIGNED_MEMBER = '__unassigned__';

function keepMemberSelectPopoverOpen(event: {
  target: EventTarget | null;
  preventDefault: () => void;
}) {
  const target = event.target as HTMLElement | null;
  if (
    target?.closest('[data-pipeline-select-content="true"]') ||
    target?.closest('[data-hypha-combobox-content]')
  ) {
    event.preventDefault();
  }
}

function MemberOptionFace({
  label,
  avatarUrl,
}: {
  label: string;
  avatarUrl?: string | null;
}) {
  if (avatarUrl) {
    return (
      <Image
        src={avatarUrl}
        alt=""
        width={24}
        height={24}
        className="size-6 shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-neutral-4 text-[11px] font-semibold text-neutral-11">
      {label.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

function QuestRosterCombobox({
  members,
  value,
  onChange,
  placeholder,
  allowUnassigned = false,
}: {
  members: readonly Person[];
  value: string | null;
  onChange: (person: Person | null) => void;
  placeholder: string;
  allowUnassigned?: boolean;
}) {
  const roster = members.filter((person) => person.id > 0);
  const options = [
    ...(allowUnassigned
      ? [
          {
            value: UNASSIGNED_MEMBER,
            label: 'Unassigned',
            searchText: 'unassigned',
            avatarUrl: null as string | null,
          },
        ]
      : []),
    ...roster.map((person) => {
      const label = personRosterDisplayLabel(person, 'Participant');
      return {
        value: String(person.id),
        label,
        searchText: [label, person.nickname, person.email]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
        avatarUrl: person.avatarUrl ?? null,
      };
    }),
  ];

  return (
    <Combobox
      options={options}
      initialValue={value ?? (allowUnassigned ? UNASSIGNED_MEMBER : '')}
      placeholder={placeholder}
      searchPlaceholder="Search participants…"
      emptyListMessage="No participants found."
      allowEmptyChoice={false}
      className="h-10 w-full justify-between rounded-none px-3 text-left font-normal normal-case tracking-normal md:w-full"
      onChange={(next) => {
        if (!next || next === UNASSIGNED_MEMBER) {
          onChange(null);
          return;
        }
        onChange(roster.find((person) => String(person.id) === next) ?? null);
      }}
      renderOption={(option) => (
        <>
          {option.value === UNASSIGNED_MEMBER ? (
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-neutral-4 text-[11px] text-neutral-11">
              —
            </span>
          ) : (
            <MemberOptionFace
              label={option.label}
              avatarUrl={option.avatarUrl}
            />
          )}
          <span className="truncate">{option.label}</span>
        </>
      )}
      renderValue={(option) =>
        option ? (
          <span className="flex min-w-0 flex-1 items-center justify-start gap-2 text-left">
            {option.value === UNASSIGNED_MEMBER ? null : (
              <MemberOptionFace
                label={option.label}
                avatarUrl={option.avatarUrl}
              />
            )}
            <span className="truncate text-left">{option.label}</span>
          </span>
        ) : (
          <span className="truncate text-left text-neutral-11">
            {placeholder}
          </span>
        )
      }
    />
  );
}

function buildMemberPersonCatalog(
  spaceMembers: readonly Person[],
  extraNames: readonly (string | null | undefined)[],
): Person[] {
  const byId = new Map<number, Person>();
  const knownNames = new Set<string>();

  for (const person of spaceMembers) {
    if (!person || typeof person.id !== 'number') continue;
    const label = personRosterDisplayLabel(person, '').trim();
    if (!label) continue;
    if (
      byId.has(person.id) ||
      (person.id <= 0 && knownNames.has(label.toLowerCase()))
    )
      continue;
    byId.set(person.id, person);
    knownNames.add(label.toLowerCase());
  }

  let syntheticId = -1;
  for (const raw of extraNames) {
    const clean = raw ? stripViewerYouMarker(raw).trim() : '';
    if (!clean || knownNames.has(clean.toLowerCase())) continue;
    knownNames.add(clean.toLowerCase());
    byId.set(syntheticId, {
      id: syntheticId,
      name: clean,
      surname: '',
    } as Person);
    syntheticId -= 1;
  }

  return [...byId.values()];
}

function findPersonInCatalog(
  catalog: readonly Person[],
  query: { id?: string | number | null; name?: string | null },
): Person | null {
  if (query.id != null && query.id !== '') {
    const numeric = Number(query.id);
    if (Number.isFinite(numeric)) {
      const byId = catalog.find((p) => p.id === numeric);
      if (byId) return byId;
    }
  }
  const clean = query.name
    ? stripViewerYouMarker(query.name).trim().toLowerCase()
    : '';
  if (!clean) return null;
  return (
    catalog.find(
      (p) =>
        personRosterDisplayLabel(p, '').trim().toLowerCase() === clean ||
        (p.nickname && p.nickname.trim().toLowerCase() === clean),
    ) ?? null
  );
}

/** Skip a repeat of the same section payload so a focused editor can publish each real change. */
function useChangedPublish() {
  const lastSignature = useRef<string | null>(null);
  return useCallback((signature: string, publish: () => void) => {
    if (signature === lastSignature.current) return;
    lastSignature.current = signature;
    publish();
  }, []);
}

function milestoneHasTasks(row: EditableQuestMilestone): boolean {
  return (row.tasks?.length ?? 0) > 0;
}

function unnamedMilestoneHasTasks(row: EditableQuestMilestone): boolean {
  return row.name.trim().length === 0 && milestoneHasTasks(row);
}

function cleanEditableMilestones(
  rows: EditableQuestMilestone[],
): EditableQuestMilestone[] {
  return rows
    .map((row) => ({
      ...row,
      name: row.name.trim(),
      description: storedQuestRichText(row.description),
      dueDate: row.dueDate?.trim() || null,
      ownerName: row.ownerName?.trim() || null,
    }))
    .filter((row) => row.name.length > 0 || milestoneHasTasks(row));
}

function stagedQuestMember(
  person: Person | null,
  roleLabel: string,
  bullets: string[],
): EditableQuestMember | null {
  if (!person) return null;
  const memberName = personRosterDisplayLabel(person, 'Participant').trim();
  if (!memberName) return null;
  const responsibilities = bullets.map((item) => item.trim()).filter(Boolean);
  return {
    personId: person.id > 0 ? person.id : null,
    memberName,
    memberAvatarUrl: person.avatarUrl ?? null,
    roleLabel: roleLabel.trim().slice(0, 80) || null,
    responsibilities:
      responsibilities.length > 0 ? responsibilities : ['Core contributor'],
  };
}

function membersIncludingStaged(
  rows: EditableQuestMember[],
  staged: EditableQuestMember | null,
): EditableQuestMember[] {
  const cleaned = cleanEditableMembers(rows);
  if (!staged) return cleaned;
  const name = staged.memberName.trim().toLowerCase();
  const already = cleaned.some(
    (member) =>
      member.memberName.trim().toLowerCase() === name ||
      (staged.personId != null &&
        staged.personId > 0 &&
        member.personId === staged.personId),
  );
  if (already) return cleaned;
  return cleanEditableMembers([...cleaned, staged]);
}

function cleanEditableMembers(
  rows: EditableQuestMember[],
): EditableQuestMember[] {
  return rows
    .map((member) => ({
      ...member,
      memberName: member.memberName.trim(),
      roleLabel: member.roleLabel?.trim().slice(0, 80) || null,
      responsibilities: member.responsibilities
        .map((item) => item.trim())
        .filter(Boolean),
    }))
    .filter((member) => member.memberName.length > 0);
}

function scopeDraftPayload(inMarkdown: string, outMarkdown: string) {
  const scopeInMarkdown = storedQuestRichText(inMarkdown);
  const scopeOutMarkdown = storedQuestRichText(outMarkdown);
  return {
    scopeIn: splitMarkdownLinesToBullets(scopeInMarkdown),
    scopeOut: splitMarkdownLinesToBullets(scopeOutMarkdown),
    scopeInMarkdown,
    scopeOutMarkdown,
  };
}

export type EditableQuestMilestone = {
  id?: number;
  name: string;
  description: string;
  dueDate: string | null;
  ownerPersonId?: number | null;
  ownerName: string | null;
  status: QuestMilestoneStatus;
  insertedNew?: boolean;
  wasOrder?: number;
  tasks?: Array<{
    title: string;
    type?: 'design' | 'engineering' | 'research' | 'content' | 'qa' | 'ops';
    assigneePersonId?: number | null;
    assigneeName?: string | null;
    assigneeAvatarUrl?: string | null;
  }>;
};

export type EditableQuestMember = {
  id?: number;
  personId?: number | null;
  memberName: string;
  memberAvatarUrl?: string | null;
  roleLabel?: string | null;
  responsibilities: string[];
};

export type EditableQuestDeliverable = {
  id?: number;
  name: string;
  url: string;
  note: string;
};

const LABEL_CLASS =
  'text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11';

/**
 * Same shell as the signal description dialog: pinned header and footer,
 * scrolling body, width capped to the viewport. `packages/ui` Button default
 * is the 40px labeled control.
 */
const QUEST_EDIT_DIALOG_CLASS =
  'flex min-h-0 flex-col gap-0 overflow-visible p-0';

const EDITOR_FRAME =
  'min-w-0 max-w-full overflow-hidden border border-border bg-background [&_.ProseMirror]:max-w-full [&_.ProseMirror]:whitespace-pre-wrap [&_.ProseMirror]:[overflow-wrap:anywhere] [&_.tiptap]:max-w-full [&_.tiptap]:whitespace-pre-wrap [&_.tiptap]:[overflow-wrap:anywhere]';

function ModalHeader({
  title,
  subtitle,
  onClose,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <DialogTitle className="font-display text-[18px] font-semibold text-foreground">
          {title}
        </DialogTitle>
        <button
          type="button"
          onClick={onClose}
          className="text-neutral-11 hover:text-foreground"
          aria-label="Close"
        >
          <X className="size-4" />
        </button>
      </div>
      <DialogDescription
        className={subtitle ? 'text-xs text-neutral-11' : 'sr-only'}
      >
        {subtitle ?? title}
      </DialogDescription>
    </div>
  );
}

function ModalFooter({
  onCancel,
  onSave,
  disabled,
}: {
  onCancel: () => void;
  onSave: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-end gap-2">
      <Button
        type="button"
        variant="outline"
        colorVariant="neutral"
        onClick={onCancel}
      >
        Cancel
      </Button>
      <Button
        type="button"
        colorVariant="neutral"
        disabled={disabled}
        className="bg-foreground text-background hover:bg-foreground/90"
        data-space-primary=""
        onClick={onSave}
      >
        Save
      </Button>
    </div>
  );
}

function QuestEditDialogFrame({
  title,
  subtitle,
  onClose,
  onCancel,
  onSave,
  saveDisabled,
  children,
  className,
  ...contentProps
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  onCancel: () => void;
  onSave: () => void;
  saveDisabled?: boolean;
  children: ReactNode;
  className?: string;
} & Omit<
  ComponentProps<typeof DialogContent>,
  'children' | 'className' | 'title'
>) {
  return (
    <DialogContent
      hideCloseButton
      data-quest-edit-dialog=""
      className={cn(QUEST_EDIT_DIALOG_CLASS, className)}
      {...contentProps}
      onCloseAutoFocus={(event) => {
        contentProps.onCloseAutoFocus?.(event);
        event.preventDefault();
      }}
      onPointerDownOutside={(event) => {
        contentProps.onPointerDownOutside?.(event);
        if (event.defaultPrevented) return;
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest(
            '[data-radix-popper-content-wrapper], [data-quest-date-popover]',
          )
        ) {
          event.preventDefault();
        }
      }}
      onInteractOutside={(event) => {
        contentProps.onInteractOutside?.(event);
        if (event.defaultPrevented) return;
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest(
            '[data-radix-popper-content-wrapper], [data-quest-date-popover]',
          )
        ) {
          event.preventDefault();
        }
      }}
    >
      {/*
        Clip the header/body/footer, not the dialog root. Combobox portals
        into `[role=dialog]`; overflow-hidden on the root would clip it, and
        a body portal sits outside the dialog FocusScope so search cannot
        be typed.
      */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <style>{`
        [data-quest-edit-dialog] .ProseMirror,
        [data-quest-edit-dialog] .tiptap {
          max-width: 100%;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          word-break: break-word;
        }
      `}</style>
        <div className="shrink-0 px-5 pb-3 pt-5">
          <ModalHeader title={title} subtitle={subtitle} onClose={onClose} />
        </div>
        <div
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-3 [overflow-wrap:anywhere]"
          data-testid="quest-edit-dialog-body"
          style={{ overflowWrap: 'anywhere' }}
        >
          {children}
        </div>
        <div className="shrink-0 border-t border-border bg-background px-5 py-3">
          <ModalFooter
            onCancel={onCancel}
            onSave={onSave}
            disabled={saveDisabled}
          />
        </div>
      </div>
    </DialogContent>
  );
}

export function EditQuestNameModal({
  open,
  onOpenChange,
  value,
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onSave: (next: string) => void;
  /** Create-draft autosave. Fires while the field still has focus. */
  onLiveChange?: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const wasOpenRef = useRef(false);
  const publishChange = useChangedPublish();
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;
    if (!wasOpen || !onLiveChange) setDraft(value);
  }, [onLiveChange, open, value]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit name"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        saveDisabled={!draft.trim()}
        onSave={() => {
          if (!draft.trim()) return;
          onSave(draft.trim());
          onOpenChange(false);
        }}
      >
        <div className="space-y-1.5">
          <label className={LABEL_CLASS}>NAME</label>
          <Input
            value={draft}
            onChange={(event) => {
              const next = event.target.value;
              setDraft(next);
              publishChange(next, () => onLiveChange?.(next));
            }}
            placeholder="e.g. Onboarding matcher"
            className="h-10 rounded-none bg-background-2"
          />
        </div>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

export function EditQuestGoalModal({
  open,
  onOpenChange,
  value,
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onSave: (next: string) => void;
  /** Create-draft autosave. Fires while the editor still has focus. */
  onLiveChange?: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const wasOpenRef = useRef(false);
  const publishChange = useChangedPublish();
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;
    if (!wasOpen || !onLiveChange) setDraft(value);
  }, [onLiveChange, open, value]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit goal"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        onSave={() => {
          onSave(storedQuestRichText(draft));
          onOpenChange(false);
        }}
      >
        <div className="space-y-1.5">
          <label className={LABEL_CLASS}>GOAL</label>
          <div className={EDITOR_FRAME}>
            <RichTextEditor
              compactToolbar
              markdown={draft}
              onChange={(markdown) => {
                setDraft(markdown);
                const stored = storedQuestRichText(markdown);
                publishChange(stored, () => onLiveChange?.(stored));
              }}
              placeholder="Describe the quest goal…"
              bordered={false}
            />
          </div>
        </div>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

export function EditQuestScopeModal({
  open,
  onOpenChange,
  scopeIn,
  scopeOut,
  scopeInMarkdown,
  scopeOutMarkdown,
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scopeIn: string[];
  scopeOut: string[];
  scopeInMarkdown?: string;
  scopeOutMarkdown?: string;
  onSave: (next: {
    scopeIn: string[];
    scopeOut: string[];
    scopeInMarkdown: string;
    scopeOutMarkdown: string;
  }) => void;
  onLiveChange?: (next: {
    scopeIn: string[];
    scopeOut: string[];
    scopeInMarkdown: string;
    scopeOutMarkdown: string;
  }) => void;
}) {
  const [inMd, setInMd] = useState(
    scopeInMarkdown?.trim() || bulletsToMarkdownList(scopeIn),
  );
  const [outMd, setOutMd] = useState(
    scopeOutMarkdown?.trim() || bulletsToMarkdownList(scopeOut),
  );
  const wasOpenRef = useRef(false);
  const publishChange = useChangedPublish();
  const publishScope = (nextIn: string, nextOut: string) => {
    const payload = scopeDraftPayload(nextIn, nextOut);
    publishChange(JSON.stringify(payload), () => onLiveChange?.(payload));
  };

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (shouldResetQuestModalDraft(open, wasOpen)) {
      setInMd(scopeInMarkdown?.trim() || bulletsToMarkdownList(scopeIn));
      setOutMd(scopeOutMarkdown?.trim() || bulletsToMarkdownList(scopeOut));
    }
  }, [open, scopeIn, scopeInMarkdown, scopeOut, scopeOutMarkdown]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit scope"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        onSave={() => {
          onSave(scopeDraftPayload(inMd, outMd));
          onOpenChange(false);
        }}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className={LABEL_CLASS}>IN SCOPE</label>
            <div className={EDITOR_FRAME}>
              <RichTextEditor
                compactToolbar
                markdown={inMd}
                onChange={(markdown) => {
                  setInMd(markdown);
                  publishScope(markdown, outMd);
                }}
                placeholder="• First item in scope…"
                bordered={false}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className={LABEL_CLASS}>OUT OF SCOPE</label>
            <div className={EDITOR_FRAME}>
              <RichTextEditor
                compactToolbar
                markdown={outMd}
                onChange={(markdown) => {
                  setOutMd(markdown);
                  publishScope(inMd, markdown);
                }}
                placeholder="• First item out of scope…"
                bordered={false}
              />
            </div>
          </div>
        </div>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

export function EditQuestSuccessModal({
  open,
  onOpenChange,
  value,
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onSave: (next: string) => void;
  onLiveChange?: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const wasOpenRef = useRef(false);
  const publishChange = useChangedPublish();
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;
    if (!wasOpen || !onLiveChange) setDraft(value);
  }, [onLiveChange, open, value]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit success criteria"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        onSave={() => {
          onSave(storedQuestRichText(draft));
          onOpenChange(false);
        }}
      >
        <div className="space-y-1.5">
          <label className={LABEL_CLASS}>SUCCESS CRITERIA</label>
          <div className={EDITOR_FRAME}>
            <RichTextEditor
              compactToolbar
              markdown={draft}
              onChange={(markdown) => {
                setDraft(markdown);
                const stored = storedQuestRichText(markdown);
                publishChange(stored, () => onLiveChange?.(stored));
              }}
              placeholder="• Measurable outcome…"
              bordered={false}
            />
          </div>
        </div>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

export function EditQuestLeadModal({
  open,
  onOpenChange,
  leadName,
  leadPersonId,
  spaceMembers = [],
  spaceMemberNames = [],
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadName: string;
  leadPersonId?: number | null;
  spaceMembers?: Person[];
  spaceMemberNames?: string[];
  onSave: (nextLeadName: string, nextLeadPersonId?: number | null) => void;
  onLiveChange?: (
    nextLeadName: string,
    nextLeadPersonId?: number | null,
  ) => void;
}) {
  const catalog = useMemo(
    () =>
      buildMemberPersonCatalog(spaceMembers, [
        leadName,
        ...spaceMemberNames,
      ]).filter((p) => p.id > 0),
    [leadName, spaceMemberNames, spaceMembers],
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const wasOpenRef = useRef(false);
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open || wasOpen) return;
    const match = findPersonInCatalog(catalog, {
      id: leadPersonId,
      name: leadName,
    });
    setSelectedId(match ? String(match.id) : null);
  }, [catalog, leadName, leadPersonId, open]);

  const selectedPerson = useMemo(
    () => findPersonInCatalog(catalog, { id: selectedId, name: leadName }),
    [catalog, leadName, selectedId],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit lead"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        saveDisabled={!selectedPerson}
        onPointerDownOutside={keepMemberSelectPopoverOpen}
        onInteractOutside={keepMemberSelectPopoverOpen}
        onFocusOutside={keepMemberSelectPopoverOpen}
        onSave={() => {
          if (!selectedPerson) return;
          const label = personRosterDisplayLabel(
            selectedPerson,
            'Participant',
          ).trim();
          if (!label) return;
          onSave(label, selectedPerson.id > 0 ? selectedPerson.id : null);
          onOpenChange(false);
        }}
      >
        <div className="space-y-1.5">
          <label className={LABEL_CLASS}>LEAD</label>
          <QuestRosterCombobox
            members={catalog}
            value={selectedId}
            placeholder="Select a participant…"
            onChange={(next) => {
              setSelectedId(next ? String(next.id) : null);
              if (!next || !onLiveChange) return;
              const label = personRosterDisplayLabel(
                next,
                'Participant',
              ).trim();
              if (!label) return;
              onLiveChange(label, next.id > 0 ? next.id : null);
            }}
          />
        </div>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

function questStoredDateToPickerDate(
  value: string | null | undefined,
): Date | undefined {
  const parsed = parseQuestCalendarDate(value);
  if (!parsed) return undefined;
  return new Date(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0, 0);
}

function pickerDateToQuestStored(date: Date): string | null {
  const year = date.getFullYear();
  if (year < 2000 || year > 2100) return null;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function EditQuestTargetDateModal({
  open,
  onOpenChange,
  value,
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string | null;
  onSave: (next: string | null) => void;
  onLiveChange?: (next: string | null) => void;
}) {
  const [draft, setDraft] = useState(value ?? '');
  const wasOpenRef = useRef(false);
  const publishChange = useChangedPublish();
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;
    if (!wasOpen || !onLiveChange) setDraft(value ?? '');
  }, [onLiveChange, open, value]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit target date"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        onSave={() => {
          onSave(draft.trim() || null);
          onOpenChange(false);
        }}
      >
        <div className="space-y-1.5">
          <label className={LABEL_CLASS}>TARGET DATE</label>
          <DatePicker
            value={questStoredDateToPickerDate(draft)}
            placeholder="20 November 2026"
            className="w-full normal-case tracking-normal"
            formatLabel={(date) =>
              formatQuestCalendarDate(pickerDateToQuestStored(date) ?? '')
            }
            onChange={(next) => {
              if (!(next instanceof Date)) return;
              const stored = pickerDateToQuestStored(next);
              if (!stored) return;
              setDraft(stored);
              publishChange(stored, () => onLiveChange?.(stored));
            }}
          />
          {draft.trim() ? (
            <button
              type="button"
              className="text-xs text-neutral-11 underline-offset-2 hover:underline"
              onClick={() => {
                setDraft('');
                publishChange('', () => onLiveChange?.(null));
              }}
            >
              Clear date
            </button>
          ) : null}
        </div>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

export function EditQuestRewardsModal({
  open,
  onOpenChange,
  rewards,
  spaceSlug,
  tokenSymbols = QUEST_DEFAULT_REWARD_TOKENS,
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rewards: QuestReward[];
  spaceSlug?: string;
  tokenSymbols?: readonly string[];
  onSave: (next: QuestReward[]) => void;
  onLiveChange?: (next: QuestReward[]) => void;
}) {
  const [rows, setRows] = useState<QuestReward[]>(rewards);
  const wasOpenRef = useRef(false);
  const publishChange = useChangedPublish();

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open && !wasOpen) {
      setRows(rewards.length > 0 ? rewards : [{ amount: '', token: 'USDC' }]);
    }
  }, [open, rewards]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit quest reward"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        onSave={() => {
          onSave(
            rows.filter(
              (r) => r.amount.trim().length > 0 && r.token.trim().length > 0,
            ),
          );
          onOpenChange(false);
        }}
      >
        <div className="space-y-2.5">
          <label className={LABEL_CLASS}>QUEST REWARD</label>
          <QuestRewardRowsEditor
            rows={rows}
            onChange={(next) => {
              setRows(next);
              const stored = next.filter(
                (row) =>
                  row.amount.trim().length > 0 && row.token.trim().length > 0,
              );
              publishChange(JSON.stringify(stored), () =>
                onLiveChange?.(stored),
              );
            }}
            spaceSlug={spaceSlug}
            tokenSymbols={tokenSymbols}
          />
        </div>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

/**
 * Edit Milestones modal (Figma node 47:2):
 * Each milestone has a name, target date, owner, and RichTextEditor description.
 * Supports "+ Add milestone here" between rows with automatic M1/M2/M3… renumbering,
 * plus "Add milestone".
 */
export function EditQuestMilestonesModal({
  open,
  onOpenChange,
  milestones,
  spaceMembers = [],
  spaceMemberNames = [],
  showStatusSelect = false,
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  milestones: EditableQuestMilestone[];
  spaceMembers?: Person[];
  spaceMemberNames?: string[];
  showStatusSelect?: boolean;
  onSave: (next: EditableQuestMilestone[]) => void;
  onLiveChange?: (next: EditableQuestMilestone[]) => void;
}) {
  const t = useTranslations('SpaceQuests');
  const [pendingRemoveIndex, setPendingRemoveIndex] = useState<number | null>(
    null,
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [rows, setRowsState] = useState<EditableQuestMilestone[]>(() =>
    milestones.map((milestone, index) => ({
      ...milestone,
      insertedNew: false,
      wasOrder: index + 1,
    })),
  );
  const wasOpenRef = useRef(false);
  const onLiveChangeRef = useRef(onLiveChange);
  onLiveChangeRef.current = onLiveChange;
  const publishChange = useChangedPublish();
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const setRows = (
    updater:
      | EditableQuestMilestone[]
      | ((current: EditableQuestMilestone[]) => EditableQuestMilestone[]),
  ) => {
    const next =
      typeof updater === 'function' ? updater(rowsRef.current) : updater;
    rowsRef.current = next;
    setRowsState(next);
    const cleaned = cleanEditableMilestones(next);
    publishChange(JSON.stringify(cleaned), () =>
      onLiveChangeRef.current?.(cleaned),
    );
  };

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open && !wasOpen) {
      setPendingRemoveIndex(null);
      setNameError(null);
      setRowsState(
        milestones.map((m, i) => ({
          ...m,
          insertedNew: false,
          wasOrder: i + 1,
        })),
      );
    }
  }, [milestones, open]);

  const ownerCatalog = useMemo(
    () =>
      buildMemberPersonCatalog(spaceMembers, [
        ...spaceMemberNames,
        ...rows.map((r) => r.ownerName),
      ]),
    [rows, spaceMemberNames, spaceMembers],
  );
  const defaultOwnerName: string | null = null;
  const defaultOwnerId: number | null = null;

  const insertAt = (index: number) => {
    setPendingRemoveIndex(null);
    setRows((current) => {
      const next = [...current];
      next.splice(index, 0, {
        name: '',
        description: '',
        dueDate: '',
        ownerPersonId: defaultOwnerId,
        ownerName: defaultOwnerName,
        status: 'not_started',
        insertedNew: true,
      });
      return next;
    });
  };

  const removeAt = (index: number) => {
    setPendingRemoveIndex(null);
    setRows((current) => current.filter((_, idx) => idx !== index));
  };

  const requestRemove = (index: number) => {
    const taskCount = rowsRef.current[index]?.tasks?.length ?? 0;
    if (taskCount > 0) {
      setPendingRemoveIndex(index);
      return;
    }
    removeAt(index);
  };

  const moveRow = (index: number, direction: -1 | 1) => {
    setPendingRemoveIndex(null);
    setRows((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (!item) return current;
      next.splice(target, 0, item);
      return next;
    });
  };

  const chrome = milestoneEditorChrome(rows.length);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit milestones"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        onPointerDownOutside={keepMemberSelectPopoverOpen}
        onInteractOutside={keepMemberSelectPopoverOpen}
        onFocusOutside={keepMemberSelectPopoverOpen}
        onSave={() => {
          if (rows.some(unnamedMilestoneHasTasks)) {
            setNameError(t('milestones.nameRequiredWithTasks'));
            return;
          }
          setNameError(null);
          onSave(cleanEditableMilestones(rows));
          onOpenChange(false);
        }}
      >
        <div className="space-y-3">
          {nameError ? (
            <p
              className="text-[13px] text-error-11"
              role="alert"
              data-testid="milestone-name-required"
            >
              {nameError}
            </p>
          ) : null}
          {rows.map((item, idx) => {
            const order = idx + 1;
            const renumberedLabel = `M${order}`;

            return (
              <div key={idx} className="space-y-3">
                {idx > 0 ? (
                  <div className="flex items-center gap-2 py-1">
                    <div className="h-px flex-1 border-t border-dashed border-border" />
                    <button
                      type="button"
                      onClick={() => insertAt(idx)}
                      data-testid={`insert-milestone-before-${order}`}
                      className="border border-border bg-background px-3 py-1 text-[11px] font-semibold text-foreground hover:bg-neutral-3"
                    >
                      Add milestone here
                    </button>
                    <div className="h-px flex-1 border-t border-dashed border-border" />
                  </div>
                ) : null}

                <div className="space-y-2.5 border border-border bg-background p-3">
                  {pendingRemoveIndex === idx ? (
                    <div
                      className="space-y-3"
                      data-testid="remove-milestone-confirm"
                      role="alert"
                    >
                      <p className="text-[13px] leading-relaxed text-neutral-11">
                        {t('milestones.removeWithTasks', {
                          count: item.tasks?.length ?? 0,
                          name: item.name.trim() || renumberedLabel,
                        })}
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          colorVariant="neutral"
                          className="rounded-none"
                          onClick={() => setPendingRemoveIndex(null)}
                          data-testid="cancel-remove-milestone"
                        >
                          {t('milestones.removeKeep')}
                        </Button>
                        <Button
                          type="button"
                          className="rounded-none bg-foreground text-background hover:bg-foreground/90"
                          onClick={() => removeAt(idx)}
                          data-space-danger=""
                          data-testid="confirm-remove-milestone"
                        >
                          {t('milestones.removeConfirm')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-neutral-11">
                          {renumberedLabel}
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Move ${renumberedLabel} up`}
                            disabled={idx === 0}
                            onClick={() => moveRow(idx, -1)}
                            data-testid={`move-milestone-up-${order}`}
                          >
                            <ArrowUp className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Move ${renumberedLabel} down`}
                            disabled={idx >= rows.length - 1}
                            onClick={() => moveRow(idx, 1)}
                            data-testid={`move-milestone-down-${order}`}
                          >
                            <ArrowDown className="size-4" />
                          </Button>
                          {rows.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => requestRemove(idx)}
                              className="text-xs text-neutral-11 hover:text-foreground"
                              data-testid={`remove-milestone-${order}`}
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-col gap-2.5 sm:flex-row">
                        <div className="flex-1 space-y-1">
                          <label className={LABEL_CLASS}>NAME</label>
                          <Input
                            value={item.name}
                            onChange={(e) => {
                              const next = [...rows];
                              next[idx] = { ...item, name: e.target.value };
                              setRows(next);
                              if (
                                nameError &&
                                !next.some(unnamedMilestoneHasTasks)
                              ) {
                                setNameError(null);
                              }
                            }}
                            placeholder="e.g. Draft review with stewards"
                            className="h-10 rounded-none bg-background"
                          />
                        </div>
                        <div className="w-full space-y-1 sm:w-[140px]">
                          <label className={LABEL_CLASS}>TARGET DATE</label>
                          <Input
                            value={item.dueDate ?? ''}
                            onChange={(e) => {
                              const next = [...rows];
                              next[idx] = { ...item, dueDate: e.target.value };
                              setRows(next);
                            }}
                            placeholder="Nov 13"
                            className="h-10 rounded-none bg-background"
                          />
                        </div>
                      </div>

                      <div className="flex flex-col gap-2.5 sm:flex-row">
                        <div
                          className="min-w-0 flex-1 space-y-1"
                          data-testid={`quest-milestone-owner-${order}`}
                        >
                          <label className={LABEL_CLASS}>OWNER</label>
                          <QuestRosterCombobox
                            members={ownerCatalog}
                            allowUnassigned
                            value={(() => {
                              const matched = findPersonInCatalog(
                                ownerCatalog,
                                {
                                  id: item.ownerPersonId,
                                  name: item.ownerName,
                                },
                              );
                              return matched && matched.id > 0
                                ? String(matched.id)
                                : UNASSIGNED_MEMBER;
                            })()}
                            placeholder="Unassigned"
                            onChange={(next) => {
                              const rowsNext = [...rows];
                              rowsNext[idx] = {
                                ...item,
                                ownerPersonId:
                                  next && next.id > 0 ? next.id : null,
                                ownerName: next
                                  ? personRosterDisplayLabel(
                                      next,
                                      'Participant',
                                    ).trim() || null
                                  : null,
                              };
                              setRows(rowsNext);
                            }}
                          />
                        </div>
                        {showStatusSelect ? (
                          <div className="w-full space-y-1 sm:w-[150px]">
                            <label className={LABEL_CLASS}>STATUS</label>
                            <QuestMilestoneStatusSelect
                              value={item.status}
                              ariaLabel="Status"
                              className="w-full"
                              onChange={(status) => {
                                const next = [...rows];
                                next[idx] = { ...item, status };
                                setRows(next);
                              }}
                            />
                          </div>
                        ) : null}
                      </div>

                      <div className="space-y-1">
                        <label className={LABEL_CLASS}>DESCRIPTION</label>
                        <div className={EDITOR_FRAME}>
                          <RichTextEditor
                            compactToolbar
                            markdown={item.description}
                            onChange={(md) => {
                              const next = [...rows];
                              next[idx] = { ...item, description: md };
                              setRows(next);
                            }}
                            placeholder="• Milestone deliverables and criteria…"
                            bordered={false}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setPendingRemoveIndex(null);
            setRows([
              ...rows,
              {
                name: '',
                description: '',
                dueDate: '',
                ownerPersonId: defaultOwnerId,
                ownerName: defaultOwnerName,
                status: 'not_started',
                insertedNew: true,
              },
            ]);
          }}
          data-testid="add-milestone-at-end"
          className="text-xs font-semibold text-foreground hover:underline"
        >
          {chrome.addLabel}
        </button>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

/**
 * Edit Members modal (Figma node 32:148 & 33:2):
 * Lists members with RESPONSIBILITY bullets (+ Add Responsibility) and an ADD MEMBER box
 * (PERSON picker + RESPONSIBILITY bullets + ADD TO QUEST).
 */
export function EditQuestMembersModal({
  open,
  onOpenChange,
  members,
  spaceMembers = [],
  spaceMemberNames = [],
  onSave,
  onLiveChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  members: EditableQuestMember[];
  spaceMembers?: Person[];
  spaceMemberNames?: string[];
  onSave: (next: EditableQuestMember[]) => void;
  onLiveChange?: (next: EditableQuestMember[]) => void;
}) {
  const [rows, setRowsState] = useState<EditableQuestMember[]>([]);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [newRoleLabel, setNewRoleLabel] = useState('');
  const [newBullets, setNewBullets] = useState<string[]>(['']);
  const wasOpenRef = useRef(false);
  const onLiveChangeRef = useRef(onLiveChange);
  onLiveChangeRef.current = onLiveChange;
  const publishChange = useChangedPublish();
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const setRows = (
    updater:
      | EditableQuestMember[]
      | ((current: EditableQuestMember[]) => EditableQuestMember[]),
  ) => {
    const next =
      typeof updater === 'function' ? updater(rowsRef.current) : updater;
    rowsRef.current = next;
    setRowsState(next);
    const cleaned = cleanEditableMembers(next);
    publishChange(JSON.stringify(cleaned), () =>
      onLiveChangeRef.current?.(cleaned),
    );
  };

  const memberCatalog = useMemo(
    () =>
      buildMemberPersonCatalog(spaceMembers, [
        ...spaceMemberNames,
        ...members.map((m) => m.memberName),
      ]),
    [members, spaceMemberNames, spaceMembers],
  );

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open && !wasOpen) {
      setRowsState(
        members.map((m) => {
          const matched = findPersonInCatalog(memberCatalog, {
            id: m.personId,
            name: m.memberName,
          });
          return {
            ...m,
            personId:
              m.personId ?? (matched && matched.id > 0 ? matched.id : null),
            memberAvatarUrl: m.memberAvatarUrl ?? matched?.avatarUrl ?? null,
            responsibilities:
              m.responsibilities.length > 0 ? [...m.responsibilities] : [''],
          };
        }),
      );
      setSelectedPersonId(null);
      setNewRoleLabel('');
      setNewBullets(['']);
    }
  }, [memberCatalog, members, open]);

  const selectedPerson = useMemo(
    () => findPersonInCatalog(memberCatalog, { id: selectedPersonId }),
    [memberCatalog, selectedPersonId],
  );

  const publishVisibleMembers = (
    currentRows: EditableQuestMember[],
    person: Person | null,
    roleLabel: string,
    bullets: string[],
  ) => {
    const next = membersIncludingStaged(
      currentRows,
      stagedQuestMember(person, roleLabel, bullets),
    );
    publishChange(JSON.stringify(next), () => onLiveChangeRef.current?.(next));
  };

  const handleAddMemberToQuest = () => {
    if (!selectedPerson) return;
    const cleanName = personRosterDisplayLabel(
      selectedPerson,
      'Participant',
    ).trim();
    if (!cleanName) return;
    const bullets = newBullets.map((b) => b.trim()).filter(Boolean);
    setRows([
      ...rows,
      {
        personId: selectedPerson.id > 0 ? selectedPerson.id : null,
        memberName: cleanName,
        memberAvatarUrl: selectedPerson.avatarUrl ?? null,
        roleLabel: newRoleLabel.trim().slice(0, 80) || null,
        responsibilities: bullets.length > 0 ? bullets : ['Core contributor'],
      },
    ]);
    setSelectedPersonId(null);
    setNewRoleLabel('');
    setNewBullets(['']);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit participants"
        subtitle="Who is on this quest, and what concrete outcomes each person owns (one bullet per outcome)."
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        onPointerDownOutside={keepMemberSelectPopoverOpen}
        onInteractOutside={keepMemberSelectPopoverOpen}
        onFocusOutside={keepMemberSelectPopoverOpen}
        onSave={() => {
          onSave(
            membersIncludingStaged(
              rowsRef.current,
              stagedQuestMember(selectedPerson, newRoleLabel, newBullets),
            ),
          );
          onOpenChange(false);
        }}
      >
        <div className="space-y-2.5">
          {rows.map((member, mIdx) => {
            return (
              <div
                key={mIdx}
                className="space-y-2 border border-border bg-background p-3"
              >
                <div className="flex items-center gap-2.5">
                  <PersonAvatar
                    size="sm"
                    shape="circle"
                    avatarSrc={member.memberAvatarUrl ?? undefined}
                    userName={member.memberName}
                    personId={
                      member.personId && member.personId > 0
                        ? member.personId
                        : undefined
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-foreground">
                      {member.memberName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setRows(rows.filter((_, idx) => idx !== mIdx))
                    }
                    className="text-xs text-neutral-11 hover:text-foreground"
                    aria-label={`Remove ${member.memberName}`}
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-1">
                  <label
                    className={LABEL_CLASS}
                    htmlFor={`quest-participant-role-${mIdx}`}
                  >
                    ROLE
                  </label>
                  <Input
                    id={`quest-participant-role-${mIdx}`}
                    value={member.roleLabel ?? ''}
                    maxLength={80}
                    onChange={(e) => {
                      const next = [...rows];
                      next[mIdx] = { ...member, roleLabel: e.target.value };
                      setRows(next);
                    }}
                    placeholder="Optional"
                    className="h-10 rounded-none bg-background"
                    data-testid={`quest-participant-role-${mIdx}`}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className={LABEL_CLASS}>RESPONSIBILITY</label>
                  <div className="space-y-1.5 border border-border bg-background-2 p-2.5">
                    {member.responsibilities.map((bullet, bIdx) => (
                      <div key={bIdx} className="flex items-center gap-2">
                        <span className="text-xs text-neutral-11">•</span>
                        <input
                          type="text"
                          value={bullet}
                          onChange={(e) => {
                            const next = [...rows];
                            const nextResp = [...member.responsibilities];
                            nextResp[bIdx] = e.target.value;
                            next[mIdx] = {
                              ...member,
                              responsibilities: nextResp,
                            };
                            setRows(next);
                          }}
                          placeholder="Concrete responsibility outcome…"
                          className="flex-1 bg-transparent text-[13px] text-foreground outline-none"
                        />
                        {member.responsibilities.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...rows];
                              next[mIdx] = {
                                ...member,
                                responsibilities:
                                  member.responsibilities.filter(
                                    (_, i) => i !== bIdx,
                                  ),
                              };
                              setRows(next);
                            }}
                            className="text-xs text-neutral-11 hover:text-foreground"
                          >
                            ×
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...rows];
                      next[mIdx] = {
                        ...member,
                        responsibilities: [...member.responsibilities, ''],
                      };
                      setRows(next);
                    }}
                    className="text-xs font-semibold text-neutral-11 hover:text-foreground"
                  >
                    + Add Responsibility
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* ADD MEMBER card */}
        <div className="space-y-2.5 border border-border bg-background-2 p-3">
          <p className={LABEL_CLASS}>ADD PARTICIPANT</p>
          <div className="space-y-1">
            <label className={LABEL_CLASS}>PERSON</label>
            <QuestRosterCombobox
              members={memberCatalog}
              value={selectedPersonId}
              placeholder="Choose or search a participant…"
              onChange={(next) => {
                setSelectedPersonId(next ? String(next.id) : null);
                publishVisibleMembers(
                  rowsRef.current,
                  next,
                  newRoleLabel,
                  newBullets,
                );
              }}
            />
          </div>
          <div className="space-y-1">
            <label className={LABEL_CLASS} htmlFor="quest-new-participant-role">
              ROLE
            </label>
            <Input
              id="quest-new-participant-role"
              value={newRoleLabel}
              maxLength={80}
              onChange={(e) => {
                setNewRoleLabel(e.target.value);
                publishVisibleMembers(
                  rowsRef.current,
                  selectedPerson,
                  e.target.value,
                  newBullets,
                );
              }}
              placeholder="Optional"
              className="h-10 rounded-none bg-background"
              data-testid="quest-new-participant-role"
            />
          </div>
          <div className="space-y-1">
            <label className={LABEL_CLASS}>RESPONSIBILITY</label>
            <div className="space-y-1.5 border border-border bg-background p-2.5">
              {newBullets.map((b, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="text-xs text-neutral-11">•</span>
                  <input
                    type="text"
                    value={b}
                    onChange={(e) => {
                      const next = [...newBullets];
                      next[idx] = e.target.value;
                      setNewBullets(next);
                      publishVisibleMembers(
                        rowsRef.current,
                        selectedPerson,
                        newRoleLabel,
                        next,
                      );
                    }}
                    placeholder="First concrete responsibility…"
                    className="flex-1 bg-transparent text-[13px] text-foreground outline-none"
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setNewBullets([...newBullets, ''])}
              className="text-xs font-medium text-neutral-11 hover:text-foreground"
            >
              + Add Responsibility
            </button>
          </div>
          <Button
            type="button"
            colorVariant="neutral"
            onClick={handleAddMemberToQuest}
            disabled={!selectedPerson}
            className="bg-foreground text-background hover:bg-foreground/90"
            data-space-primary=""
          >
            Add to quest
          </Button>
        </div>
      </QuestEditDialogFrame>
    </Dialog>
  );
}

/**
 * Edit Deliverables modal (Figma node 54:25 — 02-edit-deliverables.png):
 * Only available on Active Quests; any Quest member can edit.
 */
export type QuestDeliverableSaveResult = void | {
  ok: boolean;
  code?: string | null;
  message?: string;
  path?: ReadonlyArray<string | number> | null;
};

export function EditQuestDeliverablesModal({
  open,
  onOpenChange,
  deliverables,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deliverables: ReadonlyArray<{
    id?: number;
    name: string;
    url?: string | null;
    note?: string | null;
  }>;
  onSave: (
    next: EditableQuestDeliverable[],
  ) => QuestDeliverableSaveResult | Promise<QuestDeliverableSaveResult>;
}) {
  const t = useTranslations('SpaceQuests');
  const [rows, setRows] = useState<EditableQuestDeliverable[]>([]);
  const [urlErrors, setUrlErrors] = useState<ReadonlySet<number>>(new Set());
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const wasOpenRef = useRef(false);
  const urlErrorText = t('deliverableUrl');

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (shouldResetQuestModalDraft(open, wasOpen)) {
      setRows(
        deliverables.length > 0
          ? deliverables.map((d) => ({
              id: d.id,
              name: d.name,
              url: d.url ?? '',
              note: d.note ?? '',
            }))
          : [{ name: '', url: '', note: '' }],
      );
      setUrlErrors(new Set());
      setFormError(null);
    }
  }, [deliverables, open]);

  const invalidUrlIndexes = (draft: readonly EditableQuestDeliverable[]) => {
    const indexes = new Set<number>();
    draft.forEach((row, index) => {
      const url = row.url.trim();
      if (url.length > 0 && !isAllowedQuestDeliverableUrl(url)) {
        indexes.add(index);
      }
    });
    return indexes;
  };

  const handleSave = async () => {
    const invalid = invalidUrlIndexes(rows);
    if (invalid.size > 0) {
      setUrlErrors(invalid);
      setFormError(null);
      return;
    }
    const cleaned = rows
      .map((row) => ({
        ...row,
        name: storedQuestPlainField(row.name),
        url: storedQuestPlainField(row.url),
        note: storedQuestPlainField(row.note),
      }))
      .filter((row) => row.name.length > 0);
    setSaving(true);
    try {
      const result = await onSave(cleaned);
      if (result && result.ok === false) {
        const failure = result;
        const serverIndex = failure?.path?.[1];
        if (
          failure?.code === QUEST_DELIVERABLE_URL_CODE ||
          failure?.message === QUEST_DELIVERABLE_URL_MESSAGE
        ) {
          const namedIndexes = rows.flatMap((row, index) =>
            row.name.trim() ? [index] : [],
          );
          const formIndex =
            typeof serverIndex === 'number'
              ? namedIndexes[serverIndex]
              : undefined;
          setUrlErrors(
            new Set(
              formIndex != null
                ? [formIndex]
                : namedIndexes.length > 0
                ? namedIndexes
                : [0],
            ),
          );
          setFormError(null);
          return;
        }
        setFormError(failure?.message ?? t('deliverableSaveError'));
        return;
      }
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <QuestEditDialogFrame
        title="Edit deliverables"
        onClose={() => onOpenChange(false)}
        onCancel={() => onOpenChange(false)}
        onSave={() => {
          void handleSave();
        }}
        saveDisabled={saving}
      >
        <div className="space-y-3">
          {rows.map((row, idx) => (
            <div
              key={idx}
              className="space-y-2 border border-border bg-background-2 p-3"
            >
              <div className="flex items-center justify-between">
                <span className={LABEL_CLASS}>DELIVERABLE {idx + 1}</span>
                <button
                  type="button"
                  onClick={() =>
                    setRows(rows.filter((_, itemIdx) => itemIdx !== idx))
                  }
                  className="text-[11px] font-semibold text-neutral-11 hover:text-foreground"
                >
                  Remove
                </button>
              </div>

              <div className="space-y-1">
                <label className={LABEL_CLASS}>NAME</label>
                <Input
                  value={row.name}
                  onChange={(e) => {
                    const next = [...rows];
                    next[idx] = { ...row, name: e.target.value };
                    setRows(next);
                  }}
                  placeholder="e.g. Space Context editor (8 sections)"
                  className="h-10 rounded-none bg-background"
                />
              </div>

              <div className="space-y-1">
                <label className={LABEL_CLASS}>LINK (OPTIONAL)</label>
                <Input
                  value={row.url}
                  onChange={(e) => {
                    const next = [...rows];
                    next[idx] = { ...row, url: e.target.value };
                    setRows(next);
                    if (urlErrors.has(idx)) {
                      const remaining = new Set(urlErrors);
                      remaining.delete(idx);
                      setUrlErrors(remaining);
                    }
                  }}
                  placeholder="https://github.com/..."
                  aria-invalid={urlErrors.has(idx) || undefined}
                  data-testid={`deliverable-url-${idx}`}
                  className="h-10 rounded-none bg-background"
                />
                {urlErrors.has(idx) ? (
                  <p
                    className="text-[12px] text-error-11"
                    data-testid={`deliverable-url-error-${idx}`}
                  >
                    {urlErrorText}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1">
                <label className={LABEL_CLASS}>NOTE (OPTIONAL)</label>
                <Input
                  value={row.note}
                  onChange={(e) => {
                    const next = [...rows];
                    next[idx] = { ...row, note: e.target.value };
                    setRows(next);
                  }}
                  placeholder="Short status or context note"
                  className="h-10 rounded-none bg-background"
                />
              </div>
            </div>
          ))}
        </div>

        {formError ? (
          <p
            className="text-[12px] text-error-11"
            data-testid="deliverable-save-error"
          >
            {formError}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => setRows([...rows, { name: '', url: '', note: '' }])}
          data-testid="add-deliverable-button"
          className="flex h-10 min-h-10 w-full items-center justify-center gap-1.5 border border-dashed border-border px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-11 hover:border-foreground hover:text-foreground"
        >
          <Plus className="size-3.5" />
          Add deliverable
        </button>
      </QuestEditDialogFrame>
    </Dialog>
  );
}
