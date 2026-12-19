import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  readQuestsListing,
  updateSpaceQuestRecord,
} from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  QUEST_GOAL_LIMIT,
  QUEST_HEALTH_STATES,
  QUEST_MILESTONE_STATUSES,
  QUEST_PATCH_STATUSES,
  QUEST_RESPONSIBILITY_LIMIT,
  QUEST_SCOPE_ITEM_LIMIT,
  QUEST_SCOPE_TEXT_LIMIT,
  QUEST_SUCCESS_CRITERIA_LIMIT,
} from '../../space-quests/constants';
import { bulletsToMarkdownList } from '../../space-quests/markdown';
import type { schemaPatchSpaceQuest } from '../../space-quests/validation';
import {
  QUEST_WEB_LINK_MAX,
  blankToNull,
  isSafeWebLink,
} from '../../space-quests/web-link';
import { isCalendarDate } from '../create-quest-draft';
import { QUESTS_WRITE_SCOPE } from '../create-quest-draft/scope';
import { resolveHandlesToPeople, type HandleField } from '../mention-people';
import {
  questEditRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';

const isoDate = z.string().trim().refine(isCalendarDate);
const BOARD_SLUG = /^[a-z0-9_]+$/;
const HANDLE = z.string().trim().min(1).max(120);

const scopeList = z
  .array(z.string().trim().min(1).max(QUEST_SCOPE_ITEM_LIMIT))
  .max(50)
  .refine(
    (items) => bulletsToMarkdownList(items).length <= QUEST_SCOPE_TEXT_LIMIT,
  );

const milestoneInput = z.object({
  order: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(10_000).optional(),
  dueDate: isoDate.nullable().optional(),
  status: z.enum(QUEST_MILESTONE_STATUSES).optional(),
  owner: HANDLE.nullable().optional(),
});

const memberInput = z.object({
  handle: HANDLE,
  roleLabel: z.string().trim().max(80).nullable().optional(),
  responsibilities: z
    .array(z.string().trim().min(1).max(QUEST_RESPONSIBILITY_LIMIT))
    .max(25)
    .optional(),
});

const deliverableInput = z.object({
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

/**
 * What an AI client may change on a quest: the app's patch fields, named as the other quest
 * MCP tools name them (title, board, handles, milestone `order`). No person ids, avatars,
 * or proposal-document link.
 */
const updateQuestSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    questSlug: z.string().trim().min(1).max(200),
    title: z.string().trim().min(1).max(160).optional(),
    goal: z.string().max(QUEST_GOAL_LIMIT).optional(),
    scopeIn: scopeList.optional(),
    scopeOut: scopeList.optional(),
    successCriteria: z.string().max(QUEST_SUCCESS_CRITERIA_LIMIT).optional(),
    rewards: z
      .array(
        z.object({
          amount: z
            .string()
            .trim()
            .max(40)
            .regex(/^\d+(\.\d+)?$/),
          token: z
            .string()
            .trim()
            .min(1)
            .max(24)
            .regex(/^[A-Za-z0-9._$-]+$/),
        }),
      )
      .max(12)
      .optional(),
    targetDate: isoDate.nullable().optional(),
    board: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(BOARD_SLUG)
      .nullable()
      .optional(),
    lead: HANDLE.optional(),
    status: z.enum(QUEST_PATCH_STATUSES).optional(),
    healthState: z.enum(QUEST_HEALTH_STATES).optional(),
    healthMarker: z.number().int().min(0).max(100).optional(),
    healthSummary: z.string().max(4000).optional(),
    milestones: z.array(milestoneInput).max(30).optional(),
    members: z.array(memberInput).max(50).optional(),
    deliverables: z.array(deliverableInput).max(40).optional(),
    stewardHealthSummaries: z.boolean().optional(),
    memberUpdateAlerts: z.boolean().optional(),
    deliverablesEnabled: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.goal !== undefined ||
      value.scopeIn !== undefined ||
      value.scopeOut !== undefined ||
      value.successCriteria !== undefined ||
      value.rewards !== undefined ||
      value.targetDate !== undefined ||
      value.board !== undefined ||
      value.lead !== undefined ||
      value.status !== undefined ||
      value.healthState !== undefined ||
      value.healthMarker !== undefined ||
      value.healthSummary !== undefined ||
      value.milestones !== undefined ||
      value.members !== undefined ||
      value.deliverables !== undefined ||
      value.stewardHealthSummaries !== undefined ||
      value.memberUpdateAlerts !== undefined ||
      value.deliverablesEnabled !== undefined,
    { message: 'empty', path: ['empty'] },
  );

export type UpdateQuestInput = z.input<typeof updateQuestSchema>;

export const QUEST_UPDATE_CHANGED = [
  'title',
  'goal',
  'scopeIn',
  'scopeOut',
  'successCriteria',
  'rewards',
  'targetDate',
  'board',
  'lead',
  'status',
  'health',
  'milestones',
  'members',
  'deliverables',
  'settings',
] as const;
export type QuestUpdateChanged = (typeof QUEST_UPDATE_CHANGED)[number];

export type UpdatedQuest = {
  spaceId: number;
  questId: number;
  spaceSlug: string;
  questSlug: string;
  status: string;
  updatedAt: string;
  changed: QuestUpdateChanged[];
};

export type UpdateQuestDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  questSlug: 'The quest slug is required.',
  title: 'The title must be 1 to 160 characters.',
  goal: `The goal must be at most ${QUEST_GOAL_LIMIT} characters.`,
  scopeIn: `At most 50 in-scope items, each 1 to ${QUEST_SCOPE_ITEM_LIMIT} characters and ${QUEST_SCOPE_TEXT_LIMIT} characters in all.`,
  scopeOut: `At most 50 out-of-scope items, each 1 to ${QUEST_SCOPE_ITEM_LIMIT} characters and ${QUEST_SCOPE_TEXT_LIMIT} characters in all.`,
  successCriteria: `The success criteria must be at most ${QUEST_SUCCESS_CRITERIA_LIMIT} characters.`,
  rewards:
    'At most 12 rewards, each an amount as a plain number and a token symbol of 1 to 40 characters.',
  targetDate:
    'The target date must be a date as YYYY-MM-DD, or null to clear it.',
  board: 'The board must be a board slug of the space, or null to clear it.',
  lead: 'The lead must be a member or delegate named by the handle from hypha_list_members.',
  status: 'The status must be active, paused, completed or archived.',
  healthState: 'The health state must be on_track, at_risk or off_track.',
  healthMarker: 'The health marker must be an integer from 0 to 100.',
  healthSummary: 'The health summary must be at most 4,000 characters.',
  milestones:
    'At most 30 milestones, each with a name of 1 to 160 characters. Use `order` from hypha_get_quest to edit one; omit `order` to add one. The list replaces the current milestones.',
  members:
    'At most 50 members, each a member or delegate named by the handle from hypha_list_members. The list replaces the current members.',
  deliverables:
    'At most 40 deliverables, each a name of 1 to 200 characters and an optional http or https link.',
  stewardHealthSummaries: 'stewardHealthSummaries must be true or false.',
  memberUpdateAlerts: 'memberUpdateAlerts must be true or false.',
  deliverablesEnabled: 'deliverablesEnabled must be true or false.',
  empty: 'Give at least one field to change.',
};

function displayName(person: {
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

function firstIssueField(error: z.ZodError): string {
  const path = error.issues[0]?.path ?? [];
  if (path[0] === undefined) return '';
  return String(path[0]);
}

async function resolveOneHandle(
  ctx: WriteCtx,
  web3SpaceId: number | null | undefined,
  handle: string,
  field: HandleField,
) {
  const resolved = await resolveHandlesToPeople(ctx, {
    web3SpaceId,
    slugs: [handle],
    field,
  });
  if (!resolved.ok) return resolved;
  const person = resolved.people[0];
  if (!person) {
    return failure('invalid_input', FIELD_RULES[field] ?? FIELD_RULES.lead, {
      field,
    });
  }
  return { ok: true as const, person };
}

/**
 * Feature function "update a quest" for a person acting through an AI client. In order:
 * validate, find the space, apply the write rule (scope, grant, visibility, on-chain member or
 * delegate), find the quest, resolve handles, map milestone `order` to id, take one write from
 * the person's budget, then patch through the app's own function (which checks lead/member,
 * archived and proposed). People are named by handle; milestones by `order`.
 */
export async function updateQuest(
  input: UpdateQuestInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: UpdateQuestDeps,
): Promise<{ ok: true; data: UpdatedQuest } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;
  if (ctx.actor.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const person = ctx.actor.person;

  const parsed = updateQuestSchema.safeParse(input);
  if (!parsed.success) {
    const field = firstIssueField(parsed.error);
    const nested =
      field === 'milestones'
        ? 'milestone'
        : field === 'members'
        ? 'members'
        : field === 'deliverables'
        ? 'deliverables'
        : field === 'empty'
        ? 'empty'
        : field;
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      ...(nested === 'milestone' ||
      nested === 'members' ||
      nested === 'lead' ||
      nested === 'owner' ||
      nested === 'deliverables' ||
      nested === 'empty' ||
      field === 'board'
        ? { field: nested }
        : {}),
    });
  }
  const data = parsed.data;

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: data.spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: QUESTS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  const listing = await readQuestsListing(ctx, {
    spaceId: space.id,
    slug: data.questSlug,
    includeArchived: true,
    offset: 0,
    limit: 1,
  });
  const quest = listing.items[0];
  if (!quest || quest.slug !== data.questSlug) {
    return failure('not_found', 'Quest not found');
  }

  const web3SpaceId =
    typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null;

  const patch: z.infer<typeof schemaPatchSpaceQuest> = {};
  const changed: QuestUpdateChanged[] = [];

  if (data.title !== undefined) {
    patch.name = data.title;
    changed.push('title');
  }
  if (data.goal !== undefined) {
    patch.goal = data.goal;
    changed.push('goal');
  }
  if (data.scopeIn !== undefined) {
    patch.scopeIn = data.scopeIn;
    changed.push('scopeIn');
  }
  if (data.scopeOut !== undefined) {
    patch.scopeOut = data.scopeOut;
    changed.push('scopeOut');
  }
  if (data.successCriteria !== undefined) {
    patch.successCriteria = data.successCriteria;
    changed.push('successCriteria');
  }
  if (data.rewards !== undefined) {
    patch.rewards = data.rewards;
    changed.push('rewards');
  }
  if (data.targetDate !== undefined) {
    patch.targetDate = data.targetDate;
    changed.push('targetDate');
  }
  if (data.board !== undefined) {
    patch.domain = data.board;
    changed.push('board');
  }
  if (data.status !== undefined) {
    patch.status = data.status;
    changed.push('status');
  }
  if (
    data.healthState !== undefined ||
    data.healthMarker !== undefined ||
    data.healthSummary !== undefined
  ) {
    if (data.healthState !== undefined) patch.healthState = data.healthState;
    if (data.healthMarker !== undefined) patch.healthMarker = data.healthMarker;
    if (data.healthSummary !== undefined) {
      patch.healthSummary = data.healthSummary;
    }
    changed.push('health');
  }

  if (data.lead !== undefined) {
    const resolved = await resolveOneHandle(
      ctx,
      web3SpaceId,
      data.lead,
      'lead',
    );
    if (!resolved.ok) return resolved;
    patch.leadPersonId = resolved.person.id;
    patch.leadName =
      displayName(resolved.person) ?? resolved.person.slug ?? data.lead;
    changed.push('lead');
  }

  if (data.members !== undefined) {
    const named = [...new Set(data.members.map((row) => row.handle))];
    const resolved = await resolveHandlesToPeople(ctx, {
      web3SpaceId,
      slugs: named,
      field: 'members',
    });
    if (!resolved.ok) return resolved;
    const byNamed = new Map(
      named.map((handle, index) => [handle, resolved.people[index]]),
    );
    const people = data.members.map((row) => byNamed.get(row.handle));
    if (people.some((row) => !row) || resolved.people.length !== named.length) {
      return failure('invalid_input', FIELD_RULES.members, {
        field: 'members',
      });
    }
    patch.members = data.members.map((row, index) => {
      const member = people[index]!;
      return {
        personId: member.id,
        memberName: displayName(member) ?? member.slug ?? row.handle,
        roleLabel: row.roleLabel ?? null,
        responsibilities: row.responsibilities ?? [],
      };
    });
    changed.push('members');
  }

  if (data.milestones !== undefined) {
    const seenOrders = new Set<number>();
    const ownerHandles = [
      ...new Set(
        data.milestones
          .map((item) => item.owner)
          .filter((value): value is string => typeof value === 'string'),
      ),
    ];
    let ownersByHandle = new Map<
      string,
      { id: number; name: string | null; slug: string | null }
    >();
    if (ownerHandles.length > 0) {
      const resolved = await resolveHandlesToPeople(ctx, {
        web3SpaceId,
        slugs: ownerHandles,
        field: 'owner',
      });
      if (!resolved.ok) return resolved;
      ownersByHandle = new Map(
        resolved.people.map((row) => [
          (row.slug ?? '').toLowerCase(),
          { id: row.id, name: displayName(row), slug: row.slug },
        ]),
      );
    }
    const byOrder = new Map(quest.milestones.map((item) => [item.order, item]));
    const mapped = [];
    for (const item of data.milestones) {
      if (item.order !== undefined) {
        if (seenOrders.has(item.order)) {
          return failure('invalid_input', FIELD_RULES.milestones, {
            field: 'milestone',
          });
        }
        seenOrders.add(item.order);
        const existing = byOrder.get(item.order);
        if (!existing) {
          return failure('invalid_input', FIELD_RULES.milestones, {
            field: 'milestone',
          });
        }
        const owner =
          item.owner === undefined
            ? {
                ownerPersonId: existing.ownerPersonId,
                ownerName: existing.ownerName,
              }
            : item.owner === null
            ? { ownerPersonId: null, ownerName: null }
            : (() => {
                const person = ownersByHandle.get(item.owner.toLowerCase());
                return person
                  ? {
                      ownerPersonId: person.id,
                      ownerName: person.name ?? person.slug ?? item.owner,
                    }
                  : null;
              })();
        if (owner === null) {
          return failure('invalid_input', FIELD_RULES.lead, { field: 'owner' });
        }
        mapped.push({
          id: existing.id,
          name: item.name,
          description: item.description ?? existing.description,
          dueDate: item.dueDate === undefined ? existing.dueDate : item.dueDate,
          status: item.status ?? existing.status,
          ...owner,
        });
      } else {
        const owner =
          item.owner == null
            ? { ownerPersonId: null, ownerName: null }
            : (() => {
                const person = ownersByHandle.get(item.owner.toLowerCase());
                return person
                  ? {
                      ownerPersonId: person.id,
                      ownerName: person.name ?? person.slug ?? item.owner,
                    }
                  : null;
              })();
        if (owner === null) {
          return failure('invalid_input', FIELD_RULES.lead, { field: 'owner' });
        }
        mapped.push({
          name: item.name,
          description: item.description ?? '',
          dueDate: item.dueDate ?? null,
          status: item.status ?? 'not_started',
          ...owner,
        });
      }
    }
    patch.milestones = mapped;
    changed.push('milestones');
  }

  if (data.deliverables !== undefined) {
    patch.deliverables = data.deliverables.map((item) => ({
      name: item.name,
      url: item.url ?? null,
      note: item.note ?? null,
    }));
    changed.push('deliverables');
  }

  if (
    data.deliverablesEnabled === false &&
    (data.deliverables?.length ?? 0) > 0
  ) {
    return failure(
      'invalid_input',
      'Deliverables cannot be disabled while the same change adds deliverables.',
      { field: 'deliverablesEnabled' },
    );
  }

  if (
    data.stewardHealthSummaries !== undefined ||
    data.memberUpdateAlerts !== undefined ||
    data.deliverablesEnabled !== undefined
  ) {
    if (data.stewardHealthSummaries !== undefined) {
      patch.stewardHealthSummaries = data.stewardHealthSummaries;
    }
    if (data.memberUpdateAlerts !== undefined) {
      patch.memberUpdateAlerts = data.memberUpdateAlerts;
    }
    if (data.deliverablesEnabled !== undefined) {
      patch.deliverablesEnabled = data.deliverablesEnabled;
    }
    changed.push('settings');
  }

  const slot = await rateLimiter.take(questEditRateKey(personId));
  if (!slot.ok) {
    return failure('rate_limited', 'Too many quest edits.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const updated = await updateSpaceQuestRecord(ctx, {
    spaceSlug: space.slug,
    questSlug: data.questSlug,
    patch,
    actor: {
      id: personId,
      name: displayName(person),
      avatarUrl: person.avatarUrl ?? null,
    },
  });
  if (!updated.ok) {
    switch (updated.error) {
      case 'archived':
        return failure('archived', 'The quest is archived.');
      case 'not_active':
        return failure('not_active', 'The quest is not active.');
      case 'forbidden':
        return failure(
          'forbidden',
          'Only the quest lead and quest members can edit this quest.',
          { field: 'quest' },
        );
      case 'lead_only':
        return failure(
          'forbidden',
          'Only the quest lead can change its status or transfer the lead.',
          { field: 'lead' },
        );
      case 'invalid_input':
        return failure('invalid_input', 'The input was not accepted.');
      default:
        return failure('not_found', 'Quest not found');
    }
  }

  return {
    ok: true,
    data: {
      spaceId: space.id,
      questId: updated.quest.id,
      spaceSlug: space.slug,
      questSlug: updated.quest.slug,
      status: updated.quest.status,
      updatedAt: updated.quest.updatedAt,
      changed,
    },
  };
}
