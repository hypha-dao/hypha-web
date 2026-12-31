import { and, eq, ne } from 'drizzle-orm';
import {
  documents,
  people,
  spaceCoreContributors,
  spaces,
} from '@hypha-platform/storage-postgres';
import type { DatabaseInstance } from '../../common/server/types';
import type { UpdateAgreementInput } from '../../governance/types';
import { CORE_CONTRIBUTOR_DOCUMENT_LABEL } from '../constants';

/**
 * Chain block timestamps can lag the DB clock by a small amount. A creation
 * receipt whose block time is earlier than `documents.createdAt` by more than
 * this is treated as a different, older proposal.
 */
export const CORE_CONTRIBUTOR_RECEIPT_CLOCK_SKEW_MS = 2 * 60 * 1000;

export type LinkedCreationReceipt = {
  proposalId: number;
  creator: `0x${string}`;
  blockTimestampSec: number;
  spaceId: number;
  executed: boolean;
  expired: boolean;
};

export type ReadLinkedCreationReceipt = (
  hash: `0x${string}`,
) => Promise<LinkedCreationReceipt | null>;

const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

export function asCreationTxHash(value: unknown): `0x${string}` | null {
  if (typeof value !== 'string' || !TX_HASH.test(value)) return null;
  return value as `0x${string}`;
}

function sameAddress(left: string, right: string) {
  return left.toLowerCase() === right.toLowerCase();
}

/**
 * Core Contributor vote outcomes are keyed by `documents.web3ProposalId`.
 * After this proposal's own chain id is stored, a different incoming id is a
 * conflict. Same-id retries and edits that omit the id still succeed.
 *
 * The first numeric write (the create-flow link) is kept only when a creation
 * transaction hash is supplied, its receipt decodes to `ProposalCreated` for
 * this id, the receipt block time is at or after this document with small
 * clock skew, the on-chain creator matches the document creator, and the
 * on-chain proposal belongs to this document's space. A late first link of
 * an already executed or expired proposal is kept so status sync can
 * activate or reject the role. Receipt or chain-read failure
 * rejects the write.
 */
export async function stripCoreContributorWeb3ProposalRewrite(
  {
    slug,
    fields,
    creationTxHash,
  }: {
    slug: string;
    fields: UpdateAgreementInput;
    creationTxHash?: string | null;
  },
  {
    db,
    readCreationReceipt,
  }: {
    db: DatabaseInstance;
    readCreationReceipt?: ReadLinkedCreationReceipt;
  },
): Promise<UpdateAgreementInput> {
  if (fields.web3ProposalId === undefined) return fields;
  const [doc] = await db
    .select({
      label: documents.label,
      web3ProposalId: documents.web3ProposalId,
      createdAt: documents.createdAt,
      creatorId: documents.creatorId,
      spaceId: documents.spaceId,
    })
    .from(documents)
    .where(eq(documents.slug, slug))
    .limit(1);
  if (doc?.label !== CORE_CONTRIBUTOR_DOCUMENT_LABEL) {
    return fields;
  }
  if (doc.web3ProposalId != null) {
    if (
      fields.web3ProposalId != null &&
      fields.web3ProposalId !== doc.web3ProposalId
    ) {
      throw new Error(
        'This proposal is already linked to a different on-chain id.',
      );
    }
    const { web3ProposalId: _ignored, ...rest } = fields;
    return rest;
  }
  if (fields.web3ProposalId == null) {
    return fields;
  }
  if (
    typeof fields.web3ProposalId !== 'number' ||
    !Number.isSafeInteger(fields.web3ProposalId)
  ) {
    throw new Error('The on-chain proposal id is not valid.');
  }

  const incoming = fields.web3ProposalId;
  const [taken] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.web3ProposalId, incoming),
        eq(documents.label, CORE_CONTRIBUTOR_DOCUMENT_LABEL),
        ne(documents.slug, slug),
      ),
    )
    .limit(1);
  if (taken) {
    throw new Error(
      'This on-chain proposal is already linked to another document.',
    );
  }

  const hash = asCreationTxHash(creationTxHash);
  if (!hash || !readCreationReceipt) {
    throw new Error(
      'The creation transaction is required to link this proposal.',
    );
  }
  const receipt = await readCreationReceipt(hash);
  if (!receipt) {
    throw new Error('The creation transaction could not be verified.');
  }
  if (receipt.proposalId !== incoming) {
    throw new Error('This creation transaction did not create that proposal.');
  }
  if (!doc.createdAt) {
    throw new Error('The creation transaction could not be verified.');
  }
  if (
    receipt.blockTimestampSec * 1000 + CORE_CONTRIBUTOR_RECEIPT_CLOCK_SKEW_MS <
    doc.createdAt.getTime()
  ) {
    throw new Error('This creation transaction predates the document.');
  }
  if (doc.creatorId == null) {
    throw new Error('The creation transaction could not be verified.');
  }
  const [creator] = await db
    .select({ address: people.address })
    .from(people)
    .where(eq(people.id, doc.creatorId))
    .limit(1);
  if (!creator?.address || !sameAddress(creator.address, receipt.creator)) {
    throw new Error(
      'This creation transaction was not submitted by the document creator.',
    );
  }
  if (doc.spaceId == null) {
    throw new Error('This on-chain proposal does not belong to this space.');
  }
  const [space] = await db
    .select({ web3SpaceId: spaces.web3SpaceId })
    .from(spaces)
    .where(eq(spaces.id, doc.spaceId))
    .limit(1);
  if (space?.web3SpaceId == null || receipt.spaceId !== space.web3SpaceId) {
    throw new Error('This on-chain proposal does not belong to this space.');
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
