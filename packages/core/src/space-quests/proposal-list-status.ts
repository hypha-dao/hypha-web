import type { QuestListFilter } from './constants';
import type { QuestRecord, SpaceQuestsOverview } from './types';

type QuestListFields = Pick<
  QuestRecord,
  'status' | 'proposalStatus' | 'proposalWeb3Id'
>;

/**
 * A proposed quest whose governing proposal is in the on-chain rejected set.
 * That set is `getSpaceProposals`'s second list: the vote failed, or the
 * proposal expired without execution. Creator withdrawals are not in this
 * set as rejected; `attachProposalStatusToDocument` leaves them without a
 * status, so they stay Proposed. Accepted proposals are activated separately.
 */
export function isRejectedProposedQuest(
  quest: Pick<QuestRecord, 'status' | 'proposalStatus'>,
): boolean {
  return quest.status === 'proposed' && quest.proposalStatus === 'rejected';
}

/**
 * A real published proposal is an on-chain id. A stamped vote status without
 * that id is not enough: create writes `proposed` before persist, and a GET
 * sync can stamp `rejected` onto those orphans. They are not On voting and
 * not Rejected.
 */
export function hasPublishedQuestProposal(quest: QuestListFields): boolean {
  return quest.proposalWeb3Id != null;
}

/** List chip a quest belongs to. Archived and unpublished are not chips. */
export function questListBucket(
  quest: QuestListFields,
): QuestListFilter | 'archived' | 'unpublished' {
  if (quest.status === 'archived') return 'archived';
  // No on-chain proposal: hide even if a stamp says rejected/onVoting.
  if (quest.status === 'proposed' && !hasPublishedQuestProposal(quest)) {
    return 'unpublished';
  }
  if (isRejectedProposedQuest(quest)) return 'rejected';
  // The vote passed. Activation writes `active`; until that lands, the list
  // still follows the proposal so the quest leaves On voting.
  if (quest.status === 'proposed' && quest.proposalStatus === 'accepted') {
    return 'active';
  }
  return quest.status;
}

export function questOverviewCounts(
  quests: readonly QuestListFields[],
): SpaceQuestsOverview['counts'] {
  const counts: SpaceQuestsOverview['counts'] = {
    active: 0,
    proposed: 0,
    paused: 0,
    completed: 0,
    rejected: 0,
    archived: 0,
    total: 0,
  };
  for (const quest of quests) {
    const bucket = questListBucket(quest);
    if (bucket === 'unpublished') continue;
    counts[bucket] += 1;
    if (quest.status !== 'archived') counts.total += 1;
  }
  return counts;
}

/**
 * Stamp a closed vote the proposal page already treats as rejected
 * (`awaitingDecision` and will-be-rejected), including unlinked quests
 * matched by slug. Does not invent a new status.
 */
export function applyPredictedClosedProposalStatuses(
  quests: readonly QuestRecord[],
  predicted: {
    byWeb3Id?: ReadonlyMap<number, 'rejected'>;
    bySlug?: ReadonlyMap<string, 'rejected'>;
  },
): QuestRecord[] {
  const byWeb3Id = predicted.byWeb3Id;
  const bySlug = predicted.bySlug;
  if ((!byWeb3Id || byWeb3Id.size === 0) && (!bySlug || bySlug.size === 0)) {
    return [...quests];
  }
  return quests.map((quest) => {
    if (quest.status !== 'proposed' || quest.proposalStatus === 'rejected') {
      return quest;
    }
    if (
      quest.proposalWeb3Id != null &&
      byWeb3Id?.has(Number(quest.proposalWeb3Id))
    ) {
      return { ...quest, proposalStatus: 'rejected' };
    }
    // Slug is only for unlinked quests. Do not copy an on-chain id here:
    // a Quest-labelled row is not the same as an Agreements proposal, and
    // a stamp without that id stays unpublished.
    if (quest.proposalWeb3Id == null && bySlug?.has(quest.slug)) {
      return { ...quest, proposalStatus: 'rejected' };
    }
    return quest;
  });
}

export function applyProposalStatusesToOverview(
  overview: SpaceQuestsOverview,
  statusByDocumentId: ReadonlyMap<number, 'accepted' | 'rejected' | 'onVoting'>,
): SpaceQuestsOverview {
  const quests = overview.quests.map((quest) => {
    if (quest.proposalDocumentId == null) return quest;
    const status = statusByDocumentId.get(quest.proposalDocumentId);
    if (!status) return quest;
    return { ...quest, proposalStatus: status };
  });
  return {
    ...overview,
    quests,
    counts: questOverviewCounts(quests),
  };
}
