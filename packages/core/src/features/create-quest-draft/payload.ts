import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { failure, type Failure } from '../../access/failure';
import {
  QUEST_GOAL_LIMIT,
  QUEST_MILESTONE_STATUSES,
  QUEST_RESPONSIBILITY_LIMIT,
  QUEST_SCOPE_ITEM_LIMIT,
  QUEST_SCOPE_TEXT_LIMIT,
  QUEST_STEWARD_STEPS,
  QUEST_SUCCESS_CRITERIA_LIMIT,
  QUEST_TASK_STATUSES,
  QUEST_TASK_TYPES,
  type QuestMilestoneStatus,
  type QuestStewardStep,
  type QuestTaskStatus,
  type QuestTaskType,
} from '../../space-quests/constants';
import { bulletsToMarkdownList } from '../../space-quests/markdown';
import { schemaQuestCreateDraftPayload } from '../../space-quests/validation';
import {
  QUEST_WEB_LINK_MAX,
  blankToNull,
  isSafeWebLink,
} from '../../space-quests/web-link';
import {
  resolveHandlesToPeople,
  visibleHandle,
  type HandleField,
} from '../mention-people';

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const BOARD_SLUG = /^[a-z0-9_]+$/;
export const HANDLE = z.string().trim().min(1).max(120);

/** A calendar date as YYYY-MM-DD that exists (no 30 February: `Date` would roll it over). */
export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export const isoDate = z.string().trim().refine(isCalendarDate);

export const scopeList = z
  .array(z.string().trim().min(1).max(QUEST_SCOPE_ITEM_LIMIT))
  .max(50)
  .refine(
    (items) => bulletsToMarkdownList(items).length <= QUEST_SCOPE_TEXT_LIMIT,
  );

export const rewardInput = z.object({
  amount: z
    .string()
    .trim()
    .max(40)
    .regex(/^\d+(\.\d+)?$/),
  token: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9._$-]+$/),
});

export const deliverableInput = z.object({
  name: z.string().trim().min(1).max(200),
  url: z.preprocess(
    blankToNull,
    z
      .string()
      .trim()
      .max(QUEST_WEB_LINK_MAX)
      .refine(isSafeWebLink)
      .nullable()
      .optional(),
  ),
  note: z.string().trim().max(1000).nullable().optional(),
});

export const draftTaskInput = z.object({
  title: z.string().trim().min(1).max(160),
  type: z.enum(QUEST_TASK_TYPES).optional(),
  description: z.string().trim().max(20_000).optional(),
  status: z.enum(QUEST_TASK_STATUSES).optional(),
  assignee: HANDLE.optional(),
});

export const draftMilestoneInput = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(10_000).optional(),
  dueDate: isoDate.optional(),
  status: z.enum(QUEST_MILESTONE_STATUSES).optional(),
  owner: HANDLE.optional(),
  tasks: z.array(draftTaskInput).max(50).optional(),
});

export const draftMemberInput = z.object({
  handle: HANDLE,
  roleLabel: z.string().trim().max(80).nullable().optional(),
  responsibilities: z
    .array(z.string().trim().min(1).max(QUEST_RESPONSIBILITY_LIMIT))
    .max(25)
    .optional(),
});

/** Shared field rules for create and update of a quest draft. */
export const DRAFT_FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  draftId: 'The draft id is required.',
  title: 'The title must be 1 to 200 characters.',
  goal: `The goal must be 1 to ${QUEST_GOAL_LIMIT} characters.`,
  scopeIn: `At most 50 in-scope items, each 1 to ${QUEST_SCOPE_ITEM_LIMIT} characters and ${QUEST_SCOPE_TEXT_LIMIT} characters in all.`,
  scopeOut: `At most 50 out-of-scope items, each 1 to ${QUEST_SCOPE_ITEM_LIMIT} characters and ${QUEST_SCOPE_TEXT_LIMIT} characters in all.`,
  successCriteria: `The success criteria must be at most ${QUEST_SUCCESS_CRITERIA_LIMIT} characters.`,
  milestones:
    'At most 30 milestones, each with a name of 1 to 160 characters, a description of at most 10000 characters and a due date as YYYY-MM-DD.',
  rewards:
    'At most 12 rewards, each an amount as a plain number and a token symbol of 1 to 40 characters.',
  targetDate: 'The target date must be a date as YYYY-MM-DD.',
  board: 'The board must be a board slug of the space.',
  lead: 'The lead must be a member or delegate named by the handle from hypha_list_members.',
  members:
    'At most 50 members, each a member or delegate named by the handle from hypha_list_members.',
  owner:
    'A milestone owner must be a member or delegate named by the handle from hypha_list_members.',
  assignees:
    'Each task assignee must be a member or delegate named by the handle from hypha_list_members.',
  deliverables:
    'At most 40 deliverables, each a name of 1 to 200 characters and an optional http or https link.',
  empty: 'Give at least one field to change.',
};

export function firstDraftIssueField(error: z.ZodError): string {
  const path = error.issues[0]?.path ?? [];
  if (path.includes('owner')) return 'owner';
  if (path.includes('assignee') || path.includes('assignees')) {
    return 'assignees';
  }
  if (path[0] === undefined) return '';
  return String(path[0]);
}

export function draftFieldError(field: string): Failure {
  const nested =
    field === 'milestones'
      ? 'milestone'
      : field === 'members'
      ? 'members'
      : field === 'deliverables'
      ? 'deliverables'
      : field === 'lead'
      ? 'lead'
      : field === 'owner'
      ? 'owner'
      : field === 'assignees'
      ? 'assignees'
      : field === 'empty'
      ? 'empty'
      : field;
  return failure(
    'invalid_input',
    DRAFT_FIELD_RULES[field] ?? 'Invalid input.',
    nested === 'milestone' ||
      nested === 'members' ||
      nested === 'lead' ||
      nested === 'owner' ||
      nested === 'assignees' ||
      nested === 'deliverables' ||
      nested === 'empty' ||
      field === 'board'
      ? { field: nested }
      : {},
  );
}

export function personDisplayName(person: {
  name?: string | null;
  surname?: string | null;
  nickname?: string | null;
}): string | null {
  const full = [person.name, person.surname]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return full || person.nickname?.trim() || null;
}

const STORED_LABEL_LIMIT = 120;

/** Profile labels stored on a draft, cut to the payload's 120-character limit. */
export function boundDraftLabel(
  value: string | null | undefined,
  fallback = '',
): string {
  const text = (value?.trim() || fallback).trim();
  return Array.from(text).slice(0, STORED_LABEL_LIMIT).join('');
}

export type DraftTaskContent = {
  title: string;
  type?: QuestTaskType;
  description?: string;
  status?: QuestTaskStatus;
  assignee?: string;
};

export type DraftMilestoneContent = {
  name: string;
  description?: string;
  dueDate?: string;
  status?: QuestMilestoneStatus;
  owner?: string;
  tasks?: DraftTaskContent[];
};

export type DraftMemberContent = {
  handle: string;
  roleLabel?: string | null;
  responsibilities?: string[];
};

export type DraftPeopleContent = {
  lead?: string | null;
  members?: DraftMemberContent[];
  milestones?: DraftMilestoneContent[];
};

type ResolvedPerson = {
  id: number;
  name: string | null;
  slug: string | null;
};

export type BuiltDraftTask = {
  title: string;
  type?: QuestTaskType;
  description?: string;
  status?: QuestTaskStatus;
  assigneePersonId: number | null;
  assigneeName: string | null;
};

export type BuiltDraftMilestone = {
  name: string;
  description: string;
  dueDate: string | null;
  ownerPersonId: number | null;
  ownerName: string | null;
  status: QuestMilestoneStatus;
  tasks?: BuiltDraftTask[];
};

export type BuiltDraftMember = {
  personId: number | null;
  memberName: string;
  roleLabel: string | null;
  responsibilities: string[];
};

export type BuiltDraftPeople = {
  leadPersonId: number | null;
  leadName: string;
  members: BuiltDraftMember[];
  milestones: BuiltDraftMilestone[];
};

async function resolveHandleMap(
  ctx: WriteCtx,
  web3SpaceId: number | null | undefined,
  handles: string[],
  field: HandleField,
): Promise<{ ok: true; byHandle: Map<string, ResolvedPerson> } | Failure> {
  const unique = [...new Set(handles)];
  if (unique.length === 0) return { ok: true, byHandle: new Map() };
  const resolved = await resolveHandlesToPeople(ctx, {
    web3SpaceId,
    slugs: unique,
    field,
  });
  if (!resolved.ok) return resolved;
  const byVisible = new Map<string, ResolvedPerson>();
  for (const person of resolved.people) {
    if (!person.slug) continue;
    byVisible.set(visibleHandle(person.slug), {
      id: person.id,
      name: personDisplayName(person),
      slug: person.slug,
    });
  }
  const byHandle = new Map<string, ResolvedPerson>();
  for (const handle of unique) {
    const person = byVisible.get(visibleHandle(handle));
    if (!person) {
      return failure(
        'invalid_input',
        DRAFT_FIELD_RULES[field] ?? DRAFT_FIELD_RULES.lead,
        { field },
      );
    }
    byHandle.set(handle, person);
  }
  return { ok: true, byHandle };
}

function namedPerson(
  map: Map<string, ResolvedPerson>,
  handle: string,
): ResolvedPerson | null {
  return map.get(handle) ?? null;
}

/**
 * Resolve the people named on a draft (lead, members, milestone owners, task
 * assignees) from `hypha_list_members` handles. A missing handle refuses the
 * whole call. Person ids never leave this function as input.
 */
export async function resolveDraftPeople(
  ctx: WriteCtx,
  web3SpaceId: number | null | undefined,
  content: DraftPeopleContent,
): Promise<{ ok: true; people: BuiltDraftPeople } | Failure> {
  let leadPerson: ResolvedPerson | null = null;
  if (content.lead) {
    const resolved = await resolveHandleMap(
      ctx,
      web3SpaceId,
      [content.lead],
      'lead',
    );
    if (!resolved.ok) return resolved;
    const person = namedPerson(resolved.byHandle, content.lead);
    if (!person) {
      return failure('invalid_input', DRAFT_FIELD_RULES.lead, {
        field: 'lead',
      });
    }
    leadPerson = person;
  }

  let membersByHandle = new Map<string, ResolvedPerson>();
  if (content.members && content.members.length > 0) {
    const resolved = await resolveHandleMap(
      ctx,
      web3SpaceId,
      content.members.map((row) => row.handle),
      'members',
    );
    if (!resolved.ok) return resolved;
    membersByHandle = resolved.byHandle;
  }

  const ownerHandles = [
    ...new Set(
      (content.milestones ?? [])
        .map((item) => item.owner)
        .filter((value): value is string => typeof value === 'string'),
    ),
  ];
  let ownersByHandle = new Map<string, ResolvedPerson>();
  if (ownerHandles.length > 0) {
    const resolved = await resolveHandleMap(
      ctx,
      web3SpaceId,
      ownerHandles,
      'owner',
    );
    if (!resolved.ok) return resolved;
    ownersByHandle = resolved.byHandle;
  }

  const assigneeHandles = [
    ...new Set(
      (content.milestones ?? []).flatMap((item) =>
        (item.tasks ?? [])
          .map((task) => task.assignee)
          .filter((value): value is string => typeof value === 'string'),
      ),
    ),
  ];
  let assigneesByHandle = new Map<string, ResolvedPerson>();
  if (assigneeHandles.length > 0) {
    const resolved = await resolveHandleMap(
      ctx,
      web3SpaceId,
      assigneeHandles,
      'assignees',
    );
    if (!resolved.ok) return resolved;
    assigneesByHandle = resolved.byHandle;
  }

  const members: BuiltDraftMember[] = (content.members ?? []).map((row) => {
    const person = namedPerson(membersByHandle, row.handle);
    return {
      personId: person?.id ?? 0,
      memberName: boundDraftLabel(person?.name ?? person?.slug, row.handle),
      roleLabel: row.roleLabel ?? null,
      responsibilities: row.responsibilities ?? [],
    };
  });
  if (members.some((row) => row.personId == null || row.personId === 0)) {
    return failure('invalid_input', DRAFT_FIELD_RULES.members, {
      field: 'members',
    });
  }

  const milestones: BuiltDraftMilestone[] = [];
  for (const item of content.milestones ?? []) {
    let ownerPersonId: number | null = null;
    let ownerName: string | null = null;
    if (item.owner) {
      const person = namedPerson(ownersByHandle, item.owner);
      if (!person) {
        return failure('invalid_input', DRAFT_FIELD_RULES.owner, {
          field: 'owner',
        });
      }
      ownerPersonId = person.id;
      ownerName = boundDraftLabel(person.name ?? person.slug, item.owner);
    }
    const tasks: BuiltDraftTask[] | undefined = item.tasks
      ? item.tasks.map((task) => {
          if (!task.assignee) {
            return {
              title: task.title,
              type: task.type,
              description: task.description,
              status: task.status,
              assigneePersonId: null,
              assigneeName: null,
            };
          }
          const person = namedPerson(assigneesByHandle, task.assignee);
          return {
            title: task.title,
            type: task.type,
            description: task.description,
            status: task.status,
            assigneePersonId: person?.id ?? 0,
            assigneeName: boundDraftLabel(
              person?.name ?? person?.slug,
              task.assignee,
            ),
          };
        })
      : undefined;
    if (tasks?.some((task) => task.assigneePersonId === 0)) {
      return failure('invalid_input', DRAFT_FIELD_RULES.assignees, {
        field: 'assignees',
      });
    }
    milestones.push({
      name: item.name,
      description: item.description ?? '',
      dueDate: item.dueDate ?? null,
      ownerPersonId,
      ownerName,
      status: item.status ?? 'not_started',
      ...(tasks ? { tasks } : {}),
    });
  }

  return {
    ok: true,
    people: {
      leadPersonId: leadPerson?.id ?? null,
      leadName: leadPerson
        ? boundDraftLabel(
            leadPerson.name ?? leadPerson.slug,
            content.lead ?? '',
          )
        : '',
      members,
      milestones,
    },
  };
}

/** Milestones as stored when the call names nobody: no owners or assignees. */
export function peopleWithoutHandles(
  milestones?: DraftMilestoneContent[],
): BuiltDraftPeople {
  return {
    leadPersonId: null,
    leadName: '',
    members: [],
    milestones: (milestones ?? []).map((item) => ({
      name: item.name,
      description: item.description ?? '',
      dueDate: item.dueDate ?? null,
      ownerPersonId: null,
      ownerName: null,
      status: item.status ?? 'not_started',
      ...(item.tasks
        ? {
            tasks: item.tasks.map((task) => ({
              title: task.title,
              type: task.type,
              description: task.description,
              status: task.status,
              assigneePersonId: null,
              assigneeName: null,
            })),
          }
        : {}),
    })),
  };
}

export type DraftPayloadFields = {
  title: string;
  goal: string;
  scopeIn?: string[];
  scopeOut?: string[];
  successCriteria?: string;
  rewards?: Array<{ amount: string; token: string }>;
  targetDate?: string | null;
  board?: string | null;
  deliverables?: Array<{
    name: string;
    url?: string | null;
    note?: string | null;
  }>;
};

/**
 * The step the create form's guided helper opens on: the first section the
 * draft leaves empty, so it does not ask again for what is already filled.
 */
export function firstOpenStep(
  draft: DraftPayloadFields & DraftPeopleContent,
): number {
  const filled: Partial<Record<QuestStewardStep, boolean>> = {
    goal: true,
    scope: (draft.scopeIn?.length ?? 0) + (draft.scopeOut?.length ?? 0) > 0,
    success: Boolean(draft.successCriteria),
    milestones: (draft.milestones?.length ?? 0) > 0,
    members: (draft.members?.length ?? 0) > 0,
    lead: Boolean(draft.lead),
    targetDate: Boolean(draft.targetDate),
    rewards: (draft.rewards?.length ?? 0) > 0,
    name: true,
  };
  const index = QUEST_STEWARD_STEPS.findIndex((step) => !filled[step]);
  return index === -1 ? 0 : index;
}

/** The payload the app's create form saves and reads back. */
export function buildQuestDraftPayload(
  draft: DraftPayloadFields,
  people: BuiltDraftPeople,
):
  | { ok: true; payload: z.infer<typeof schemaQuestCreateDraftPayload> }
  | { ok: false } {
  const scopeIn = draft.scopeIn ?? [];
  const scopeOut = draft.scopeOut ?? [];
  const parsed = schemaQuestCreateDraftPayload.safeParse({
    draft: {
      name: draft.title,
      goal: draft.goal,
      scopeIn,
      scopeOut,
      scopeInMarkdown: bulletsToMarkdownList(scopeIn),
      scopeOutMarkdown: bulletsToMarkdownList(scopeOut),
      successCriteria: draft.successCriteria ?? '',
      rewards: (draft.rewards ?? []).map((r) => ({
        amount: r.amount,
        token: r.token,
      })),
      milestones: people.milestones.map((m) => ({
        name: m.name,
        description: m.description,
        dueDate: m.dueDate,
        ownerPersonId: m.ownerPersonId,
        ownerName: m.ownerName,
        status: m.status,
        ...(m.tasks
          ? {
              tasks: m.tasks.map((task) => ({
                title: task.title,
                type: task.type,
                description: task.description,
                status: task.status,
                assigneePersonId: task.assigneePersonId,
                assigneeName: task.assigneeName,
              })),
            }
          : {}),
      })),
      leadName: people.leadName,
      selectedLeadPersonId: people.leadPersonId,
      members: people.members.map((member) => ({
        personId: member.personId,
        memberName: member.memberName,
        roleLabel: member.roleLabel,
        responsibilities: member.responsibilities,
      })),
      targetDate: draft.targetDate ?? null,
      domain: draft.board ?? null,
      deliverables: (draft.deliverables ?? []).map((item) => ({
        name: item.name,
        url: item.url ?? null,
        note: item.note ?? null,
      })),
    },
    messages: [],
    step: firstOpenStep({
      ...draft,
      lead: people.leadPersonId ? people.leadName : undefined,
      members: people.members.map((member) => ({
        handle: String(member.personId),
      })),
      milestones: people.milestones.map((item) => ({
        name: item.name,
        dueDate: item.dueDate ?? undefined,
      })),
    }),
    pending: null,
  });
  return parsed.success ? { ok: true, payload: parsed.data } : { ok: false };
}

/**
 * Copy people already stored on a draft, used when an update does not patch
 * lead, members or milestones so a previously valid person is not re-checked.
 */
export type StoredQuestDraft = z.infer<
  typeof schemaQuestCreateDraftPayload
>['draft'];

export type QuestDraftPatchFields = {
  title?: string;
  goal?: string;
  scopeIn?: string[];
  scopeOut?: string[];
  successCriteria?: string;
  rewards?: Array<{ amount: string; token: string }>;
  targetDate?: string | null;
  board?: string | null;
  deliverables?: Array<{
    name: string;
    url?: string | null;
    note?: string | null;
  }>;
  lead?: string | null;
  members?: DraftMemberContent[];
  milestones?: DraftMilestoneContent[];
};

/**
 * Apply only the fields the caller named onto a stored draft. Scope markdown is
 * rebuilt only when that scope list is patched, so a title-only edit keeps the
 * Helper's numbered list and any stored member or milestone metadata.
 */
export function applyQuestDraftPatch(
  stored: StoredQuestDraft,
  patch: QuestDraftPatchFields,
  people: BuiltDraftPeople,
): StoredQuestDraft {
  const next: StoredQuestDraft = { ...stored };
  if (patch.title !== undefined) next.name = patch.title;
  if (patch.goal !== undefined) next.goal = patch.goal;
  if (patch.scopeIn !== undefined) {
    next.scopeIn = patch.scopeIn;
    next.scopeInMarkdown = bulletsToMarkdownList(patch.scopeIn);
  }
  if (patch.scopeOut !== undefined) {
    next.scopeOut = patch.scopeOut;
    next.scopeOutMarkdown = bulletsToMarkdownList(patch.scopeOut);
  }
  if (patch.successCriteria !== undefined) {
    next.successCriteria = patch.successCriteria;
  }
  if (patch.rewards !== undefined) next.rewards = patch.rewards;
  if (patch.targetDate !== undefined) next.targetDate = patch.targetDate;
  if (patch.board !== undefined) next.domain = patch.board;
  if (patch.deliverables !== undefined) {
    next.deliverables = patch.deliverables.map((item) => ({
      name: item.name,
      url: item.url ?? null,
      note: item.note ?? null,
    }));
  }
  if (patch.lead !== undefined) {
    next.leadName = people.leadName;
    next.selectedLeadPersonId = people.leadPersonId;
  }
  if (patch.members !== undefined) {
    next.members = people.members.map((member) => ({
      personId: member.personId,
      memberName: member.memberName,
      roleLabel: member.roleLabel,
      responsibilities: member.responsibilities,
    }));
  }
  if (patch.milestones !== undefined) {
    next.milestones = people.milestones.map((item) => ({
      name: item.name,
      description: item.description,
      dueDate: item.dueDate,
      ownerPersonId: item.ownerPersonId,
      ownerName: item.ownerName,
      status: item.status,
      ...(item.tasks
        ? {
            tasks: item.tasks.map((task) => ({
              title: task.title,
              type: task.type,
              description: task.description,
              status: task.status,
              assigneePersonId: task.assigneePersonId,
              assigneeName: task.assigneeName,
            })),
          }
        : {}),
    }));
  }
  return next;
}

export function peopleFromStoredDraft(
  stored: StoredQuestDraft,
): BuiltDraftPeople {
  return {
    leadPersonId: stored.selectedLeadPersonId,
    leadName: stored.leadName,
    members: stored.members.map((member) => ({
      personId: member.personId ?? null,
      memberName: member.memberName,
      roleLabel: member.roleLabel ?? null,
      responsibilities: member.responsibilities ?? [],
    })),
    milestones: stored.milestones.map((item) => ({
      name: item.name,
      description: item.description ?? '',
      dueDate: item.dueDate ?? null,
      ownerPersonId: item.ownerPersonId ?? null,
      ownerName: item.ownerName ?? null,
      status: item.status ?? 'not_started',
      ...(item.tasks
        ? {
            tasks: item.tasks.map((task) => ({
              title: task.title,
              type: task.type,
              description: task.description,
              status: task.status,
              assigneePersonId: task.assigneePersonId ?? null,
              assigneeName: task.assigneeName ?? null,
            })),
          }
        : {}),
    })),
  };
}
