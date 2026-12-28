import { and, eq, ne } from 'drizzle-orm';
import {
  documents,
  spaceCoreContributors,
  spaces,
} from '@hypha-platform/storage-postgres';
import type { DatabaseInstance } from '../../common/server/types';
import type { UpdateAgreementInput } from '../../governance/types';
import { CORE_CONTRIBUTOR_DOCUMENT_LABEL } from '../constants';

/**
 * Chain timestamps can lag the DB clock. Reject a first `web3ProposalId` only
 * when the on-chain proposal started clearly before this document existed.
 * The create-flow submits after the web2 row, so its own startTime is later.
 */
export const CORE_CONTRIBUTOR_FIRST_WRITE_MAX_PROPOSAL_AGE_MS = 10 * 60 * 1000;

export type LinkedProposalCore = {
  spaceId: bigint;
  startTime: bigint;
};

export type ReadLinkedProposalCore = (
  web3ProposalId: number,
) => Promise<LinkedProposalCore | null>;

/**
 * Core Contributor vote outcomes are keyed by `documents.web3ProposalId`.
 * After this proposal's own chain id is stored, clients must not point the
 * document at a different proposal.
 *
 * The first numeric write (the create-flow link) is kept when:
 * - no other document already stores that id, and
 * - chain data, when readable, matches this space and is not clearly older
 *   than this document.
 * Chain reads that fail or return zeros are treated as unverified and do not
 * block the write — `createProposal` only sends `spaceId`, so this document
 * cannot be proven to be the tx that minted the id.
 */
export async function stripCoreContributorWeb3ProposalRewrite(
  { slug, fields }: { slug: string; fields: UpdateAgreementInput },
  {
    db,
    readProposalCore,
  }: { db: DatabaseInstance; readProposalCore?: ReadLinkedProposalCore },
): Promise<UpdateAgreementInput> {
  if (fields.web3ProposalId === undefined) return fields;
  const [doc] = await db
    .select({
      label: documents.label,
      web3ProposalId: documents.web3ProposalId,
      createdAt: documents.createdAt,
      spaceId: documents.spaceId,
    })
    .from(documents)
    .where(eq(documents.slug, slug))
    .limit(1);
  if (doc?.label !== CORE_CONTRIBUTOR_DOCUMENT_LABEL) {
    return fields;
  }
  if (doc.web3ProposalId != null) {
    const { web3ProposalId: _ignored, ...rest } = fields;
    return rest;
  }
  if (typeof fields.web3ProposalId !== 'number') {
    return fields;
  }

  const incoming = fields.web3ProposalId;
  const [taken] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(eq(documents.web3ProposalId, incoming), ne(documents.slug, slug)),
    )
    .limit(1);
  if (taken) {
    throw new Error(
      'This on-chain proposal is already linked to another document.',
    );
  }

  if (!readProposalCore) {
    return fields;
  }
  const core = await readProposalCore(incoming);
  if (!core) {
    return fields;
  }
  if (core.spaceId > 0n && doc.spaceId != null) {
    const [space] = await db
      .select({ web3SpaceId: spaces.web3SpaceId })
      .from(spaces)
      .where(eq(spaces.id, doc.spaceId))
      .limit(1);
    if (
      space?.web3SpaceId != null &&
      Number(core.spaceId) !== space.web3SpaceId
    ) {
      throw new Error('This on-chain proposal does not belong to this space.');
    }
  }
  if (core.startTime > 0n && doc.createdAt) {
    const startMs = Number(core.startTime) * 1000;
    const createdMs = doc.createdAt.getTime();
    if (
      createdMs - startMs >
      CORE_CONTRIBUTOR_FIRST_WRITE_MAX_PROPOSAL_AGE_MS
    ) {
      throw new Error(
        'This on-chain proposal existed before this document was created.',
      );
    }
  }
  return fields;
}

/**
 * Active roles are ON DELETE CASCADE from the document. Proposed and rejected
 * rows may still be removed with draft cleanup.
 */
export async function assertCoreContributorDocumentDeletable(
  { slug }: { slug: string },
  { db }: { db: DatabaseInstance },
): Promise<void> {
  const [doc] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(eq(documents.slug, slug))
    .limit(1);
  if (!doc) return;
  const [role] = await db
    .select({ status: spaceCoreContributors.status })
    .from(spaceCoreContributors)
    .where(eq(spaceCoreContributors.documentId, doc.id))
    .limit(1);
  if (role?.status === 'active') {
    throw new Error(
      'An active core contributor role cannot be deleted with this proposal.',
    );
  }
}
