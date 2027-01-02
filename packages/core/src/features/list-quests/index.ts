import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  readQuestsListing,
  selectQuestProposalDocuments,
} from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { readProposalOutcomeIds } from '../../access/chain-reads';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import {
  deriveProposalListStatus,
  type ProposalListStatus,
} from '../../access/proposal-status';
import type {
  QuestHealthState,
  QuestMilestoneStatus,
  QuestStatus,
} from '../../space-quests/constants';
import type {
  QuestListingRecord,
  QuestOrder,
} from '../../space-quests/server/list-quests-read';
import type { OriginView } from '../../origin';

export type ListQuestsInput = {
  spaceSlug: string;
  /** The stored status. */
  status?: QuestStatus;
  /** Only quests where the caller is the lead or a member. */
  mine?: boolean;
  /** Archived quests are left out unless this is set or `status` is `archived`. */
  includeArchived?: boolean;
  /**
   * Read the live state of the vote for quests that are still `proposed` (one chain read per
   * call). Off by default: the call then needs no chain read.
   */
  includeProposalStatus?: boolean;
  /** Only quests whose last activity (own change or update post) is at or after this instant. */
  updatedSince?: Date;
  /** Only quests with no activity (own change or update post) at or after this instant. */
  notUpdatedSince?: Date;
  /** Only quests with a milestone that is not done and whose due date has passed. */
  hasOverdueMilestone?: boolean;
  /** Default `recentactivity`. */
  order?: QuestOrder;
  paging: { offset: number; limit: number };
};

export type QuestItem = {
  /** Permanent quest id. The first quest made from a draft shares the draft's; a later one has its own. */
  uid: string;
  slug: string;
  name: string;
  /** As stored. A read never changes it. */
  status: QuestStatus;
  goal: string;
  scopeIn: string;
  scopeOut: string;
  successCriteria: string;
  /** `token` is a symbol; a contract address is never returned. */
  rewards: { amount: string; token: string | null }[];
  /** A calendar date as stored, or `null`. */
  targetDate: string | null;
  /** The board (domain in Hypha) the quest is grouped under, or `null`. */
  board?: string | null;
  /** Display names only. */
  lead: string;
  members: {
    name: string;
    role: string | null;
    responsibilities: string[];
    isLead: boolean;
  }[];
  milestones: {
    order: number;
    name: string;
    description: string;
    dueDate: string | null;
    ownerName: string | null;
    status: QuestMilestoneStatus;
  }[];
  deliverables: { name: string; url: string | null; note: string | null }[];
  health: {
    state: QuestHealthState;
    marker: number;
    summary: string;
    updatesThisWeek: number;
    lastUpdateAt: string | null;
    daysToTarget: number | null;
  };
  /** The proposal that commits the quest. `null` when none is linked in this space. */
  proposal: { slug: string; status: ProposalListStatus | null } | null;
  /** The stored acceptance time (set when the quest was activated), or `null`. */
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
  viewer: { isLead: boolean; isMember: boolean };
  /** The path that created the quest: kind and client name, never the client id. */
  origin: OriginView;
};

export type QuestCounts = Record<QuestStatus, number> & { total: number };

export type ListQuestsData = {
  items: QuestItem[];
  /** The quests the caller may see that match the filters, before paging. */
  total: number;
  /** Stored statuses over the quests of the space (narrowed by `mine` only). */
  counts: QuestCounts;
  asOf: string;
};

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * Feature function "list quests": the quests of one space. A quest is a commitment someone
 * is accountable for, committed through the space's agreement process (K92). It reads with
 * its own listing read (`readQuestsListing`: filters, counts and paging in the database, the
 * parts of the page's quests only) and writes nothing of any kind: it never activates a
 * quest, never opens a chat room, and never returns a draft (drafts live in their own table
 * and are author-private). The access policy runs first on the light host lookup, and no
 * rule per quest exists in the data model, so the space's access is the whole gate.
 */
export async function listQuests(
  input: ListQuestsInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListQuestsData } | Failure> {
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
    if (input.mine && personId === null) {
      return failure('unauthenticated', 'This needs a signed-in user.');
    }

    const limit = Math.min(Math.max(Math.trunc(input.paging.limit), 1), 100);
    const offset = Math.max(Math.trunc(input.paging.offset), 0);
    // Filters, counts and paging happen in the database, scoped to the one checked space.
    const listing = await readQuestsListing(ctx, {
      spaceId: host.id,
      mineOfPersonId: input.mine ? personId ?? undefined : undefined,
      status: input.status,
      includeArchived: input.includeArchived ?? false,
      updatedSince: input.updatedSince,
      notUpdatedSince: input.notUpdatedSince,
      hasOverdueMilestone: input.hasOverdueMilestone,
      order: input.order,
      offset,
      limit,
    });
    const page = listing.items;
    const counts: QuestCounts = {
      ...listing.counts,
      total: Object.values(listing.counts).reduce((sum, n) => sum + n, 0),
    };

    const built = await buildQuestItems(ctx, {
      host,
      page,
      personId,
      includeProposalStatus: input.includeProposalStatus === true,
    });
    if (!built.ok) return built;
    const items = built.items;

    return {
      ok: true,
      data: {
        items,
        total: listing.total,
        counts,
        asOf: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] list quests failed', error);
    return failure(
      'access_check_failed',
      'Quests could not be listed right now.',
    );
  }
}

/**
 * Turns quest rows (already read for one checked space) into feature items. The linked proposal
 * counts only when its document belongs to the same space; the chain is read only when asked
 * and only for a proposal that will appear in the answer. A failed chain read fails the call.
 */
export async function buildQuestItems(
  ctx: ReadCtx,
  args: {
    host: { id: number; web3SpaceId: number | null };
    page: QuestListingRecord[];
    personId: number | null;
    includeProposalStatus: boolean;
  },
): Promise<{ ok: true; items: QuestItem[] } | Failure> {
  const { host, page, personId, includeProposalStatus } = args;
  const isLead = (quest: QuestListingRecord) =>
    personId !== null && quest.leadPersonId === personId;
  const isMember = (quest: QuestListingRecord) =>
    personId !== null &&
    (isLead(quest) ||
      quest.members.some((member) => member.personId === personId));

  // The linked proposal counts only when its document belongs to this same space.
  const documentIds = [
    ...new Set(
      page
        .map((quest) => quest.proposalDocumentId)
        .filter((id): id is number => typeof id === 'number'),
    ),
  ];
  const documents = await selectQuestProposalDocuments(ctx, documentIds);

  const linkedOf = (quest: QuestListingRecord) => {
    const document =
      quest.proposalDocumentId !== null
        ? documents.get(quest.proposalDocumentId)
        : undefined;
    return document && document.spaceId === host.id && document.slug
      ? document
      : null;
  };

  let outcomes: Awaited<ReturnType<typeof readProposalOutcomeIds>> | null =
    null;
  // The chain is read only for a proposal that will appear in the answer.
  const wantsVote =
    includeProposalStatus &&
    typeof host.web3SpaceId === 'number' &&
    page.some(
      (quest) =>
        quest.status === 'proposed' && linkedOf(quest)?.web3ProposalId != null,
    );
  if (wantsVote) {
    try {
      outcomes = await readProposalOutcomeIds(host.web3SpaceId as number);
    } catch (error) {
      console.error('[features] quest proposal outcome read failed', error);
      return failure(
        'chain_read_failed',
        'Proposal status could not be read from the chain.',
      );
    }
  }

  const items = page.map((quest): QuestItem => {
    const linked = linkedOf(quest);
    const lead = isLead(quest);
    return {
      uid: quest.uid,
      slug: quest.slug,
      name: quest.name,
      status: quest.status,
      goal: quest.goal,
      scopeIn: quest.scopeInMarkdown,
      scopeOut: quest.scopeOutMarkdown,
      successCriteria: quest.successCriteria,
      rewards: quest.rewards.map((reward) => ({
        amount: reward.amount,
        token: ADDRESS.test(reward.token.trim()) ? null : reward.token,
      })),
      targetDate: quest.targetDate,
      board: quest.domain ?? null,
      lead: quest.leadName,
      members: quest.members.map((member) => ({
        name: member.memberName,
        role: member.roleLabel,
        responsibilities: member.responsibilities,
        isLead: member.isLead === true,
      })),
      milestones: quest.milestones.map((milestone) => ({
        order: milestone.order,
        name: milestone.name,
        description: milestone.description,
        dueDate: milestone.dueDate,
        ownerName: milestone.ownerName,
        status: milestone.status,
      })),
      deliverables: quest.deliverables.map((deliverable) => ({
        name: deliverable.name,
        url: deliverable.url,
        note: deliverable.note,
      })),
      health: {
        state: quest.health.state,
        marker: quest.health.marker,
        summary: quest.health.summary,
        updatesThisWeek: quest.health.updatesThisWeek,
        lastUpdateAt: quest.health.lastUpdateAt,
        daysToTarget: quest.health.daysToTarget,
      },
      proposal: linked
        ? {
            slug: linked.slug as string,
            status:
              outcomes &&
              quest.status === 'proposed' &&
              linked.web3ProposalId != null
                ? deriveProposalListStatus(linked.web3ProposalId, outcomes) ??
                  null
                : null,
          }
        : null,
      acceptedAt: quest.acceptedAt,
      createdAt: quest.createdAt,
      updatedAt: quest.updatedAt,
      viewer: { isLead: lead, isMember: isMember(quest) },
      origin: quest.origin,
    };
  });

  return { ok: true, items };
}
