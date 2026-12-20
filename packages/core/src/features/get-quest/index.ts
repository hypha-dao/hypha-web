import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  listQuestTasksForQuest,
  readQuestsListing,
  readQuestUpdatesPage,
} from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import type { QuestUpdateKind } from '../../space-quests/constants';
import type { OriginView } from '../../origin';
import { buildQuestItems, type QuestItem } from '../list-quests';
import {
  milestoneByTaskId,
  presentQuestTaskSummary,
  type QuestTaskSummary,
} from '../list-quest-tasks';

export type GetQuestInput = {
  spaceSlug: string;
  questSlug: string;
  includeProposalStatus?: boolean;
  /** The page of update posts, newest first. */
  updates: { offset: number; limit: number };
};

export type QuestUpdateItem = {
  kind: QuestUpdateKind;
  /** The author's display name as stored; never a person id or an avatar. */
  authorName: string;
  /** The milestone the update is about, or `null`. */
  milestone: { order: number | null; label: string | null } | null;
  text: string;
  /** Links the author attached, as stored; the presentation keeps plain web links only. */
  links: { label: string; url: string }[];
  /** The path that wrote the update: kind and client name, never the client id. */
  origin: OriginView;
  createdAt: string;
};

export type QuestSettings = {
  stewardHealthSummaries: boolean;
  memberUpdateAlerts: boolean;
  deliverablesEnabled: boolean;
};

export type QuestDetail = QuestItem & {
  updates: { items: QuestUpdateItem[]; total: number };
  /** Compact first page of the quest's tasks; use `listQuestTasks` for the rest. */
  tasks: { items: QuestTaskSummary[]; total: number };
  /** The quest's own settings, as the settings panel in Hypha shows them. */
  settings?: QuestSettings;
  asOf: string;
};

const TASKS_ON_QUEST = 20;

/**
 * Feature function "get quest": one quest of one space, as the list gives it, plus a page of its
 * update posts. It reads with the list's own read (a slug condition added), so a quest reads the
 * same here and in the list. The access policy runs first on the light host lookup and every
 * query carries that one space id; a quest of another space is `not_found`, the same answer as
 * an unknown slug or a space the caller may not see. Drafts live in their own table and are
 * never read. Nothing is written.
 */
export async function getQuest(
  input: GetQuestInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: QuestDetail } | Failure> {
  try {
    const host = await findSpaceHostFieldsBySlug(ctx, {
      slug: input.spaceSlug,
    });
    if (!host) return failure('not_found', 'Space not found');

    const decision = await decideSpaceAccess(host, ctx, {
      publicData: 'open',
    });
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }

    const caller = ctx.actor;
    const personId = caller.kind === 'user' ? caller.person.id : null;
    const listing = await readQuestsListing(ctx, {
      spaceId: host.id,
      slug: input.questSlug,
      includeArchived: true,
      offset: 0,
      limit: 1,
    });
    const quest = listing.items[0];
    // The query is scoped to the checked space; the slug check is a second guard.
    if (!quest || quest.slug !== input.questSlug) {
      return failure('not_found', 'Quest not found');
    }

    const limit = Math.min(Math.max(Math.trunc(input.updates.limit), 1), 50);
    const offset = Math.max(Math.trunc(input.updates.offset), 0);
    const [built, updates, tasks] = await Promise.all([
      buildQuestItems(ctx, {
        host: {
          id: host.id,
          web3SpaceId:
            typeof host.web3SpaceId === 'number' ? host.web3SpaceId : null,
        },
        page: [quest],
        personId,
        includeProposalStatus: input.includeProposalStatus === true,
      }),
      readQuestUpdatesPage(ctx, { questId: quest.id, offset, limit }),
      listQuestTasksForQuest(ctx, { questId: quest.id }),
    ]);
    if (!built.ok) return built;
    const item = built.items[0];
    if (!item) return failure('not_found', 'Quest not found');
    const milestones = milestoneByTaskId(quest);

    return {
      ok: true,
      data: {
        ...item,
        updates: {
          total: updates.total,
          items: updates.items.map((update) => ({
            kind: update.kind,
            authorName: update.authorName,
            milestone:
              update.milestoneOrder !== null || update.milestoneLabel !== null
                ? { order: update.milestoneOrder, label: update.milestoneLabel }
                : null,
            text: update.text,
            links: update.links,
            origin: update.origin,
            createdAt: update.createdAt,
          })),
        },
        tasks: {
          total: tasks.length,
          items: tasks
            .slice(0, TASKS_ON_QUEST)
            .map((task) => presentQuestTaskSummary(task, milestones)),
        },
        settings: {
          stewardHealthSummaries: quest.stewardHealthSummaries,
          memberUpdateAlerts: quest.memberUpdateAlerts,
          deliverablesEnabled: quest.deliverablesEnabled,
        },
        asOf: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] get quest failed', error);
    return failure(
      'access_check_failed',
      'The quest could not be read right now.',
    );
  }
}
