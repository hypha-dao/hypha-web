import 'server-only';

import type { DataRequest } from '../data-access/types';
import { findPeopleByIds, type RosterPersonRow } from '../data-access/members';
import {
  QUEST_MILESTONE_STATUSES,
  QUEST_TASK_STATUSES,
  QUEST_TASK_TYPES,
  type QuestMilestoneStatus,
  type QuestTaskStatus,
  type QuestTaskType,
} from '../space-quests/constants';
import type { schemaQuestCreateDraftPayload } from '../space-quests/validation';
import type { z } from 'zod';
import { cleanProfileText, personName } from './list-members';

export type QuestDraftPerson = {
  handle: string | null;
  name: string | null;
};

export type QuestDraftListItem = {
  id: number;
  /** Permanent quest id, shared with the first quest made from this draft. */
  uid: string;
  spaceSlug: string;
  title: string;
  updatedAt: string;
  authorName: string;
  viewer: { isAuthor: boolean };
};

export type QuestDraftDetail = QuestDraftListItem & {
  goal: string;
  scopeIn: string[];
  scopeOut: string[];
  successCriteria: string;
  rewards: { amount: string; token: string }[];
  targetDate: string | null;
  board: string | null;
  lead: QuestDraftPerson | null;
  members: Array<{
    handle: string | null;
    name: string | null;
    roleLabel: string | null;
    responsibilities: string[];
  }>;
  milestones: Array<{
    name: string;
    description: string;
    dueDate: string | null;
    status: QuestMilestoneStatus;
    owner: QuestDraftPerson | null;
    tasks: Array<{
      title: string;
      type: QuestTaskType | null;
      description: string | null;
      status: QuestTaskStatus | null;
      assignee: QuestDraftPerson | null;
    }>;
  }>;
  deliverables: Array<{
    name: string;
    url: string | null;
    note: string | null;
  }>;
};

type StoredDraft = z.infer<typeof schemaQuestCreateDraftPayload>['draft'];

function idsFromDraft(draft: StoredDraft): number[] {
  const ids: number[] = [];
  if (draft.selectedLeadPersonId) ids.push(draft.selectedLeadPersonId);
  for (const member of draft.members) {
    if (member.personId) ids.push(member.personId);
  }
  for (const milestone of draft.milestones) {
    if (milestone.ownerPersonId) ids.push(milestone.ownerPersonId);
    for (const task of milestone.tasks ?? []) {
      if (task.assigneePersonId) ids.push(task.assigneePersonId);
    }
  }
  return ids;
}

function personRef(
  byId: Map<number, RosterPersonRow>,
  personId: number | null | undefined,
  fallbackName: string | null | undefined,
): QuestDraftPerson | null {
  if (!personId && !fallbackName) return null;
  const row = personId ? byId.get(personId) : undefined;
  const name = row
    ? personName(row) ?? cleanProfileText(fallbackName)
    : cleanProfileText(fallbackName);
  const handle = row ? cleanProfileText(row.slug) : null;
  if (!handle && !name) return null;
  return { handle, name };
}

function milestoneStatus(value: string | undefined): QuestMilestoneStatus {
  return value &&
    (QUEST_MILESTONE_STATUSES as readonly string[]).includes(value)
    ? (value as QuestMilestoneStatus)
    : 'not_started';
}

function taskType(value: string | undefined): QuestTaskType | null {
  return value && (QUEST_TASK_TYPES as readonly string[]).includes(value)
    ? (value as QuestTaskType)
    : null;
}

function taskStatus(value: string | undefined): QuestTaskStatus | null {
  return value && (QUEST_TASK_STATUSES as readonly string[]).includes(value)
    ? (value as QuestTaskStatus)
    : null;
}

export async function presentQuestDraftDetail(
  request: DataRequest,
  args: {
    spaceSlug: string;
    authorPersonId: number;
    authorName: string;
    viewerPersonId: number;
    id: number;
    uid: string;
    updatedAt: string;
    draft: StoredDraft;
  },
): Promise<QuestDraftDetail> {
  const rows = await findPeopleByIds(request, {
    ids: idsFromDraft(args.draft),
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const draft = args.draft;
  return {
    id: args.id,
    uid: args.uid,
    spaceSlug: args.spaceSlug,
    title: draft.name,
    updatedAt: args.updatedAt,
    authorName: args.authorName,
    viewer: { isAuthor: args.authorPersonId === args.viewerPersonId },
    goal: draft.goal,
    scopeIn: draft.scopeIn,
    scopeOut: draft.scopeOut,
    successCriteria: draft.successCriteria,
    rewards: draft.rewards.map((reward) => ({
      amount: reward.amount,
      token: reward.token,
    })),
    targetDate: draft.targetDate ?? null,
    board: draft.domain || null,
    lead: personRef(byId, draft.selectedLeadPersonId, draft.leadName),
    members: draft.members.map((member) => {
      const person = personRef(byId, member.personId, member.memberName);
      return {
        handle: person?.handle ?? null,
        name: person?.name ?? cleanProfileText(member.memberName),
        roleLabel: member.roleLabel ?? null,
        responsibilities: member.responsibilities ?? [],
      };
    }),
    milestones: draft.milestones.map((item) => ({
      name: item.name,
      description: item.description ?? '',
      dueDate: item.dueDate ?? null,
      status: milestoneStatus(item.status),
      owner: personRef(byId, item.ownerPersonId, item.ownerName),
      tasks: (item.tasks ?? []).map((task) => ({
        title: task.title,
        type: taskType(task.type),
        description: task.description ?? null,
        status: taskStatus(task.status),
        assignee: personRef(byId, task.assigneePersonId, task.assigneeName),
      })),
    })),
    deliverables: (draft.deliverables ?? []).map((item) => ({
      name: item.name,
      url: item.url ?? null,
      note: item.note ?? null,
    })),
  };
}
