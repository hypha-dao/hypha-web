import { z } from 'zod';
import type {
  ListQuestDraftsData,
  QuestDraftDetail,
} from '@hypha-platform/core/server';
import { TOOLS } from '../descriptions';
import { sanitiseUserText } from '../sanitiser';
import { userText } from './user-text';
import { QUEST_TEXT_CAPS, safeWebLink } from './quests';

type QuestDraftListItem = ListQuestDraftsData['items'][number];

const F = TOOLS.hypha_list_quest_drafts.fields;
const G = TOOLS.hypha_get_quest_draft.fields;

const personSchema = z.object({
  handle: z.string().nullable(),
  userText: z.object({
    name: z.string().nullable(),
    truncated: z.array(z.enum(['name'])),
  }),
});

export const questDraftListItemSchema = z.object({
  id: z.number(),
  uid: z.string().describe(F.uid),
  url: z.string().describe(F.url),
  updatedAt: z.string(),
  viewer: z.object({ isAuthor: z.boolean() }),
  userText: z
    .object({
      title: z.string().nullable(),
      authorName: z.string().nullable(),
      truncated: z.array(z.enum(['title', 'authorName'])),
    })
    .describe(F.userText),
});
export type QuestDraftListPresented = z.infer<typeof questDraftListItemSchema>;

const draftMilestoneSchema = z.object({
  status: z.enum(['not_started', 'in_progress', 'done']),
  dueDate: z.string().nullable(),
  owner: personSchema.nullable(),
  userText: z.object({
    name: z.string().nullable(),
    description: z.string().nullable(),
    truncated: z.array(z.enum(['name', 'description'])),
  }),
  tasks: z.array(
    z.object({
      type: z
        .enum(['design', 'engineering', 'research', 'content', 'qa', 'ops'])
        .nullable(),
      status: z.enum(['todo', 'in_progress', 'in_review', 'done']).nullable(),
      assignee: personSchema.nullable(),
      userText: z.object({
        title: z.string().nullable(),
        description: z.string().nullable(),
        truncated: z.array(z.enum(['title', 'description'])),
      }),
    }),
  ),
});

export const questDraftDetailSchema = questDraftListItemSchema.extend({
  targetDate: z.string().nullable(),
  board: z.string().nullable(),
  lead: personSchema.nullable(),
  members: z.array(
    z.object({
      handle: z.string().nullable(),
      roleLabel: z.string().nullable(),
      responsibilities: z.array(z.string()),
      userText: z.object({
        name: z.string().nullable(),
        truncated: z.array(z.enum(['name'])),
      }),
    }),
  ),
  rewards: z.array(
    z.object({ amount: z.string(), token: z.string().nullable() }),
  ),
  userText: z
    .object({
      title: z.string().nullable(),
      authorName: z.string().nullable(),
      goal: z.string().nullable(),
      scopeIn: z.array(z.string()),
      scopeOut: z.array(z.string()),
      successCriteria: z.string().nullable(),
      truncated: z.array(
        z.enum(['title', 'authorName', 'goal', 'successCriteria']),
      ),
    })
    .describe(G.userText),
  milestones: z.array(draftMilestoneSchema),
  deliverables: z.array(
    z.object({
      url: z.string().nullable(),
      userText: z.object({
        name: z.string().nullable(),
        note: z.string().nullable(),
        truncated: z.array(z.enum(['name', 'note'])),
      }),
    }),
  ),
});
export type QuestDraftDetailPresented = z.infer<typeof questDraftDetailSchema>;

function presentPerson(
  person: { handle: string | null; name: string | null } | null,
) {
  if (!person) return null;
  return {
    handle: person.handle,
    userText: userText<'name'>({
      name: { value: person.name, max: QUEST_TEXT_CAPS.short },
    }),
  };
}

export function presentQuestDraftListItem(
  item: QuestDraftListItem,
  url: string,
): QuestDraftListPresented {
  return {
    id: item.id,
    uid: item.uid,
    url,
    updatedAt: item.updatedAt,
    viewer: item.viewer,
    userText: userText<'title' | 'authorName'>({
      title: { value: item.title, max: QUEST_TEXT_CAPS.name },
      authorName: { value: item.authorName, max: QUEST_TEXT_CAPS.short },
    }),
  };
}

export function presentQuestDraftDetail(
  item: QuestDraftDetail,
  url: string,
): QuestDraftDetailPresented {
  const base = presentQuestDraftListItem(item, url);
  const text = userText<'title' | 'authorName' | 'goal' | 'successCriteria'>({
    title: { value: item.title, max: QUEST_TEXT_CAPS.name },
    authorName: { value: item.authorName, max: QUEST_TEXT_CAPS.short },
    goal: {
      atWordBoundary: true,
      value: item.goal,
      max: QUEST_TEXT_CAPS.fullLong,
    },
    successCriteria: {
      atWordBoundary: true,
      value: item.successCriteria === '' ? null : item.successCriteria,
      max: QUEST_TEXT_CAPS.fullLong,
    },
  });
  return {
    ...base,
    targetDate: item.targetDate,
    board: item.board,
    lead: presentPerson(item.lead),
    members: item.members.map((member) => ({
      handle: member.handle,
      roleLabel: member.roleLabel
        ? sanitiseUserText(member.roleLabel, QUEST_TEXT_CAPS.short).text
        : null,
      responsibilities: member.responsibilities.map(
        (line) => sanitiseUserText(line, QUEST_TEXT_CAPS.responsibility).text,
      ),
      userText: userText<'name'>({
        name: { value: member.name, max: QUEST_TEXT_CAPS.short },
      }),
    })),
    rewards: item.rewards.map((reward) => ({
      amount: sanitiseUserText(reward.amount, QUEST_TEXT_CAPS.amount).text,
      token: reward.token
        ? sanitiseUserText(reward.token, QUEST_TEXT_CAPS.draftSymbol).text
        : null,
    })),
    userText: {
      ...text,
      scopeIn: item.scopeIn.map((line) => sanitiseUserText(line, 1_000).text),
      scopeOut: item.scopeOut.map((line) => sanitiseUserText(line, 1_000).text),
    },
    milestones: item.milestones.map((milestone) => ({
      status: milestone.status,
      dueDate: milestone.dueDate,
      owner: presentPerson(milestone.owner),
      userText: userText<'name' | 'description'>({
        name: { value: milestone.name, max: QUEST_TEXT_CAPS.name },
        description: {
          atWordBoundary: true,
          value: milestone.description === '' ? null : milestone.description,
          max: QUEST_TEXT_CAPS.fullMilestone,
        },
      }),
      tasks: milestone.tasks.map((task) => ({
        type: task.type,
        status: task.status,
        assignee: presentPerson(task.assignee),
        userText: userText<'title' | 'description'>({
          title: { value: task.title, max: QUEST_TEXT_CAPS.name },
          description: {
            atWordBoundary: true,
            value: task.description,
            max: QUEST_TEXT_CAPS.fullLong,
          },
        }),
      })),
    })),
    deliverables: item.deliverables.map((deliverable) => ({
      url: safeWebLink(deliverable.url),
      userText: userText<'name' | 'note'>({
        name: { value: deliverable.name, max: QUEST_TEXT_CAPS.name },
        note: { value: deliverable.note, max: QUEST_TEXT_CAPS.note },
      }),
    })),
  };
}
