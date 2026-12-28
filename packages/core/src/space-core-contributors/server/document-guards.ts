import { eq } from 'drizzle-orm';
import {
  documents,
  spaceCoreContributors,
} from '@hypha-platform/storage-postgres';
import type { DatabaseInstance } from '../../common/server/types';
import type { UpdateAgreementInput } from '../../governance/types';
import { CORE_CONTRIBUTOR_DOCUMENT_LABEL } from '../constants';

/**
 * Core Contributor vote outcomes are keyed by `documents.web3ProposalId`.
 * After this proposal's own chain id is stored, clients must not point the
 * document at a different proposal. The first write (the create-flow link)
 * is kept.
 */
export async function stripCoreContributorWeb3ProposalRewrite(
  { slug, fields }: { slug: string; fields: UpdateAgreementInput },
  { db }: { db: DatabaseInstance },
): Promise<UpdateAgreementInput> {
  if (fields.web3ProposalId === undefined) return fields;
  const [doc] = await db
    .select({
      label: documents.label,
      web3ProposalId: documents.web3ProposalId,
    })
    .from(documents)
    .where(eq(documents.slug, slug))
    .limit(1);
  if (
    doc?.label === CORE_CONTRIBUTOR_DOCUMENT_LABEL &&
    doc.web3ProposalId != null
  ) {
    const { web3ProposalId: _ignored, ...rest } = fields;
    return rest;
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
