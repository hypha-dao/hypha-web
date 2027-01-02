import { and, eq, inArray } from 'drizzle-orm';
import { documents } from '@hypha-platform/storage-postgres';
import {
  readChainClock,
  readProposalCoreBatch,
  readSpaceGovernanceBatch,
} from '../../access/chain-reads';
import {
  buildProposalTally,
  predictedClosedProposalStatus,
} from '../../access/proposal-status';
import type { TransactionalDatabase } from '../../common/server/types';
import { findSpaceShellBySlug } from '../../space/server/queries';
import {
  attachProposalStatusToDocument,
  fetchProposalOutcomeSetsForSpace,
} from '../../governance/server/resolve-document-proposal-status';
import type { Document } from '../../governance/types';
import { QUEST_DOCUMENT_LABEL } from '../constants';
import { parseQuestProposalFromDescription } from '../markdown';
import {
  applyPredictedClosedProposalStatuses,
  applyProposalStatusesToOverview,
  applyWithdrawnQuestProposals,
  questOverviewCounts,
} from '../proposal-list-status';
import type { SpaceQuestsOverview } from '../types';
import { listSpaceQuests } from './queries';
import { activateSpaceQuestByDocumentId } from './mutations';
import { platformOrigin } from '../../origin';

/** The label of the quest updates this sync writes when it activates a quest. */
export const QUEST_PROPOSAL_STATUS_SYNC_SOURCE = 'proposal-status-sync';

/**
 * Sync proposed Quests with on-chain Agreements proposal outcomes.
 * When a Quest proposal passes on-chain, transitions the Quest to Active
 * and opens its Quest channel in Messages.
 */
export async function syncSpaceQuestProposalStatuses(
  { spaceSlug }: { spaceSlug: string },
  { db }: { db: TransactionalDatabase },
): Promise<SpaceQuestsOverview | null> {
  const overview = await listSpaceQuests({ spaceSlug }, { db });
  if (!overview) return null;

  let changed = false;
  const origin = platformOrigin(QUEST_PROPOSAL_STATUS_SYNC_SOURCE);

  // Activation commits before the Matrix room exists; retry rooms that failed.
  const missingRoom = overview.quests.flatMap((q) =>
    q.status === 'active' && q.proposalDocumentId != null && !q.chatRoomId
      ? [q.proposalDocumentId]
      : [],
  );
  for (const documentId of missingRoom) {
    try {
      const count = await activateSpaceQuestByDocumentId(
        { documentId },
        { db, origin },
      );
      if (count > 0) changed = true;
    } catch (error) {
      console.error(
        '[syncSpaceQuestProposalStatuses] room activation failed',
        error,
      );
    }
  }

  const proposed = overview.quests.filter((q) => q.status === 'proposed');
  if (proposed.length === 0) {
    return changed ? listSpaceQuests({ spaceSlug }, { db }) : overview;
  }

  const documentIds = [
    ...new Set(
      proposed
        .map((q) => q.proposalDocumentId)
        .filter((id): id is number => typeof id === 'number'),
    ),
  ];
  const docs =
    documentIds.length === 0
      ? []
      : await db
          .select()
          .from(documents)
          .where(inArray(documents.id, documentIds));

  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  const outcomes =
    space?.web3SpaceId != null
      ? await fetchProposalOutcomeSetsForSpace(space.web3SpaceId, {
          blockTag: 'latest',
        })
      : null;

  const statusByDocumentId = new Map<
    number,
    'accepted' | 'rejected' | 'onVoting'
  >();
  const remember = async (doc: {
    id: number;
    web3ProposalId?: number | null;
  }) => {
    const withStatus = attachProposalStatusToDocument(
      doc as Document,
      outcomes,
    );
    if (
      withStatus.status === 'accepted' ||
      withStatus.status === 'rejected' ||
      withStatus.status === 'onVoting'
    ) {
      statusByDocumentId.set(doc.id, withStatus.status);
    }
    if (withStatus.status === 'accepted') {
      try {
        const count = await activateSpaceQuestByDocumentId(
          { documentId: doc.id },
          { db, origin },
        );
        if (count > 0) changed = true;
      } catch (error) {
        console.error(
          '[syncSpaceQuestProposalStatuses] activation failed',
          error,
        );
      }
    }
    return withStatus.status;
  };
  for (const doc of docs) {
    await remember(doc);
  }

  // A rejected vote still belongs to the quest when the proposal row was
  // never linked. The agreement description carries the quest slug.
  const slugStatus = new Map<string, 'accepted' | 'rejected' | 'onVoting'>();
  const questDocs: QuestDocForPrediction[] = space
    ? await db
        .select({
          id: documents.id,
          description: documents.description,
          web3ProposalId: documents.web3ProposalId,
        })
        .from(documents)
        .where(
          and(
            eq(documents.spaceId, space.id),
            eq(documents.label, QUEST_DOCUMENT_LABEL),
          ),
        )
    : [];
  if (space && outcomes && questDocs.length > 0) {
    // Finished votes beat onVoting when several quest proposals share a slug.
    const rank = { onVoting: 1, accepted: 2, rejected: 2 } as const;
    for (const doc of questDocs) {
      const status = await remember(doc);
      if (
        status !== 'accepted' &&
        status !== 'rejected' &&
        status !== 'onVoting'
      ) {
        continue;
      }
      const slug = parseQuestProposalFromDescription(
        doc.description,
      )?.questSlug;
      if (!slug || doc.web3ProposalId == null) continue;
      const previous = slugStatus.get(slug);
      if (!previous || rank[status] >= rank[previous]) {
        slugStatus.set(slug, status);
      }
    }
  }

  const fresh = changed
    ? await listSpaceQuests({ spaceSlug }, { db })
    : overview;
  if (!fresh) return null;
  const stamped = applyProposalStatusesToOverview(fresh, statusByDocumentId);
  let quests = stamped.quests;
  if (slugStatus.size > 0) {
    quests = quests.map((quest) => {
      if (quest.status !== 'proposed' || quest.proposalStatus != null) {
        return quest;
      }
      const status = slugStatus.get(quest.slug);
      // A stamp without an on-chain id is unpublished. Do not copy web3
      // from a Quest-labelled row; only Agreements overlay does that.
      if (status === 'accepted') {
        return { ...quest, status: 'active' as const, proposalStatus: status };
      }
      if (status === 'rejected' || status === 'onVoting') {
        return { ...quest, proposalStatus: status };
      }
      return quest;
    });
  }

  const predicted = await loadPredictedRejectedQuestProposals(
    space?.web3SpaceId ?? null,
    questDocs.length > 0 ? questDocs : docs,
    outcomes?.withdrawn,
  );
  quests = applyPredictedClosedProposalStatuses(quests, {
    ...predicted,
    withdrawnIds: outcomes?.withdrawn,
  });
  quests = applyWithdrawnQuestProposals(quests, outcomes?.withdrawn);

  return { ...stamped, quests, counts: questOverviewCounts(quests) };
}

type QuestDocForPrediction = {
  id: number;
  description: string | null;
  web3ProposalId: number | null;
};

async function loadPredictedRejectedQuestProposals(
  web3SpaceId: number | null,
  docs: readonly QuestDocForPrediction[],
  withdrawnIds?: ReadonlySet<number> | null,
): Promise<{
  byWeb3Id: Map<number, 'rejected'>;
  bySlug: Map<string, 'rejected'>;
}> {
  const byWeb3Id = new Map<number, 'rejected'>();
  const bySlug = new Map<string, 'rejected'>();
  const web3Ids = [
    ...new Set(
      docs
        .map((doc) => doc.web3ProposalId)
        .filter((id): id is number => typeof id === 'number' && id > 0),
    ),
  ];
  if (web3SpaceId == null || web3Ids.length === 0) {
    return { byWeb3Id, bySlug };
  }

  try {
    const [clock, cores, governance] = await Promise.all([
      readChainClock(),
      readProposalCoreBatch(web3Ids),
      readSpaceGovernanceBatch([web3SpaceId]),
    ]);
    const space = governance.get(web3SpaceId);
    const tallySpace =
      space != null
        ? { quorum: BigInt(space.quorum), unity: BigInt(space.unity) }
        : null;
    const rejectedWeb3 = new Set<number>();
    for (const [web3Id, core] of cores) {
      const predicted = predictedClosedProposalStatus(
        buildProposalTally(core, tallySpace, clock.nowSeconds),
      );
      if (predicted === 'rejected') {
        if (withdrawnIds?.has(web3Id)) continue;
        byWeb3Id.set(web3Id, 'rejected');
        rejectedWeb3.add(web3Id);
      }
    }
    for (const doc of docs) {
      if (doc.web3ProposalId == null || !rejectedWeb3.has(doc.web3ProposalId)) {
        continue;
      }
      const slug = parseQuestProposalFromDescription(
        doc.description,
      )?.questSlug;
      if (slug) bySlug.set(slug, 'rejected');
    }
  } catch (error) {
    console.error(
      '[syncSpaceQuestProposalStatuses] closed-vote prediction failed',
      error,
    );
  }
  return { byWeb3Id, bySlug };
}
