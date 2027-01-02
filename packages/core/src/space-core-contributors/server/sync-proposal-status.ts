import { inArray } from 'drizzle-orm';
import { documents } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { findSpaceShellBySlug } from '../../space/server/queries';
import {
  attachProposalStatusToDocument,
  fetchProposalOutcomeSetsForSpace,
} from '../../governance/server/resolve-document-proposal-status';
import type { Document } from '../../governance/types';
import { CORE_CONTRIBUTOR_PROPOSAL_STATUS_SYNC_SOURCE } from '../constants';
import type { SpaceCoreContributorsOverview } from '../types';
import {
  activateCoreContributorByDocumentId,
  expireEndedCoreContributors,
  rejectCoreContributorByDocumentId,
} from './mutations';
import { listSpaceCoreContributors } from './queries';
import { readProposalExecutedAt } from './read-proposal-core-for-link';

export { CORE_CONTRIBUTOR_PROPOSAL_STATUS_SYNC_SOURCE };

/**
 * Sync proposed Core Contributor roles with on-chain Agreements outcomes.
 * When the proposal is accepted, the person becomes an active core contributor
 * of the space. Rejected votes mark the role rejected. Ended terms expire.
 */
export async function syncSpaceCoreContributorProposalStatuses(
  { spaceSlug }: { spaceSlug: string },
  { db }: DbConfig,
): Promise<SpaceCoreContributorsOverview | null> {
  const overview = await listSpaceCoreContributors({ spaceSlug }, { db });
  if (!overview) return null;

  const proposed = overview.contributors.filter(
    (row) => row.status === 'proposed',
  );
  if (proposed.length > 0) {
    const documentIds = [...new Set(proposed.map((row) => row.documentId))];
    const docs = await db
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

    for (const doc of docs) {
      const withStatus = attachProposalStatusToDocument(
        doc as Document,
        outcomes,
      );
      if (withStatus.status === 'accepted') {
        if (doc.web3ProposalId == null) continue;
        const executedAt = await readProposalExecutedAt(doc.web3ProposalId);
        if (!executedAt) continue;
        await activateCoreContributorByDocumentId(
          { documentId: doc.id, at: executedAt },
          { db },
        );
      } else if (withStatus.status === 'rejected') {
        await rejectCoreContributorByDocumentId({ documentId: doc.id }, { db });
      }
    }
  }

  // After activation so a late first sync whose term has already ended
  // is stored expired, not left active. Execution-based dates stay.
  await expireEndedCoreContributors({ spaceSlug }, { db });

  // Always reload. A concurrent request can activate the row first, so this
  // request's update returns 0 and the opening snapshot would still be proposed.
  return listSpaceCoreContributors({ spaceSlug }, { db });
}
