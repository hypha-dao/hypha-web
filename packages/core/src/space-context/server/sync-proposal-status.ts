import { inArray } from 'drizzle-orm';
import { documents } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { findSpaceShellBySlug } from '../../space/server/queries';
import { fetchProposalOutcomeSetsForSpace } from '../../governance/server/resolve-document-proposal-status';
import { compassProposalVoteOutcome } from '../sections';
import { listSpaceContextSections } from './queries';
import {
  ratifySpaceContextSectionsByDocumentId,
  restoreOrphanProposedSpaceContextSections,
  restoreSpaceContextSectionsAfterWithdrawnProposal,
  revertSpaceContextSectionsByDocumentId,
} from './mutations';
import type { SpaceContextOverview } from '../types';

/**
 * Align Context card status with the linked Agreements proposal on-chain
 * outcome. Does not invent a second governance path.
 */
export async function syncSpaceContextProposalStatuses(
  { spaceSlug }: { spaceSlug: string },
  { db }: DbConfig,
): Promise<SpaceContextOverview | null> {
  const overview = await listSpaceContextSections({ spaceSlug }, { db });
  if (!overview) return null;

  // Only the row's id and on-chain id are read here.
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  const spaceId = space?.id ?? overview.sections[0]?.spaceId;
  let changed = false;
  if (spaceId != null) {
    const restored = await restoreOrphanProposedSpaceContextSections(
      { spaceId },
      { db },
    );
    if (restored > 0) changed = true;
  }

  const current = changed
    ? await listSpaceContextSections({ spaceSlug }, { db })
    : overview;
  if (!current) return null;

  const proposed = current.sections.filter(
    (section) =>
      section.status === 'proposed' && section.proposalDocumentId != null,
  );
  if (proposed.length === 0) return current;

  const documentIds = [
    ...new Set(
      proposed
        .map((section) => section.proposalDocumentId)
        .filter((id): id is number => typeof id === 'number'),
    ),
  ];
  const docs = await db
    .select()
    .from(documents)
    .where(inArray(documents.id, documentIds));
  const docsById = new Map(docs.map((doc) => [doc.id, doc]));

  const outcomes =
    space?.web3SpaceId != null
      ? await fetchProposalOutcomeSetsForSpace(space.web3SpaceId, {
          blockTag: 'latest',
        })
      : null;

  for (const section of proposed) {
    const documentId = section.proposalDocumentId;
    if (documentId == null) continue;
    const document = docsById.get(documentId) ?? null;
    const outcome = compassProposalVoteOutcome({
      document: document
        ? { web3ProposalId: document.web3ProposalId ?? null }
        : null,
      outcomes,
    });
    if (outcome === 'still_voting') continue;
    changed = true;
    if (outcome === 'accepted') {
      await ratifySpaceContextSectionsByDocumentId({ documentId }, { db });
    } else if (outcome === 'rejected') {
      await revertSpaceContextSectionsByDocumentId({ documentId }, { db });
    } else {
      await restoreSpaceContextSectionsAfterWithdrawnProposal(
        { documentId },
        { db },
      );
    }
  }

  return changed ? listSpaceContextSections({ spaceSlug }, { db }) : current;
}
