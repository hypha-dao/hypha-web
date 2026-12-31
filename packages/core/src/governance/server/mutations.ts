import slugify from 'slugify';
import {
  documents,
  spaceCoreContributors,
  spaces,
  tokens,
  tokenUpdates,
} from '@hypha-platform/storage-postgres';
import { CORE_CONTRIBUTOR_DOCUMENT_LABEL } from '../../space-core-contributors/constants';
import { eq, sql, and, inArray, isNull } from 'drizzle-orm';
import type { InferInsertModel } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';

import {
  CreateAgreementInput,
  UpdateAgreementInput,
  UpdateTokenInput,
  CreateTokenUpdateInput,
  TokenUpdateData,
  isTokenUpdateData,
} from '../types';
import type { DatabaseInstance } from '../../common/server/types';
import { findTokenUpdateByDocumentId } from './queries';
import { CreateTokenInput, DeleteTokenInput } from '../types';
import {
  buildUpdateTokenInputPatchFromTokenUpdateData,
  omitUndefinedValues,
} from './token-update-apply';
import { parseCapitalKey } from '../../network/capitals';
import { writeTokenCapital } from '../../network/capital-columns';
import { deleteUnacceptedProposedQuestByDocumentId } from '../../space-quests/server/delete-proposed-quest-for-document';
import { restoreSpaceContextSectionsAfterWithdrawnProposal } from '../../space-context/server/mutations';
import { requireOnChainSpace } from './require-on-chain-space';

export const createAgreement = async (
  { title, slug: maybeSlug, creatorId, ...rest }: CreateAgreementInput,
  { db }: { db: DatabaseInstance },
) => {
  if (creatorId === undefined) {
    throw new Error('creatorId is required to create agreement');
  }
  await requireOnChainSpace(rest.spaceId, { db });

  const slug =
    maybeSlug || `${slugify(title, { lower: true })}-${uuidv4().slice(0, 8)}`;

  const [newAgreement] = await db
    .insert(documents)
    .values({
      creatorId,
      title,
      slug,
      ...rest,
    })
    .returning();

  if (!newAgreement) {
    throw new Error('Failed to create agreement');
  }

  return newAgreement;
};

export const updateAgreementBySlug = async (
  { slug, chatRoomId, ...rest }: { slug: string } & UpdateAgreementInput,
  { db }: { db: DatabaseInstance },
) => {
  const requestedRoom = chatRoomId?.trim() || null;
  const patch = omitUndefinedValues(rest as Record<string, unknown>);
  // An agreement stays in the Space it was created in: a sent `spaceId` is never written.
  delete patch.spaceId;
  const otherFields = Object.keys(patch).length > 0;
  let linkedRoom: string | null | undefined;

  if (requestedRoom) {
    const [current] = await db
      .select({ id: documents.id, chatRoomId: documents.chatRoomId })
      .from(documents)
      .where(eq(documents.slug, slug))
      .limit(1);
    if (!current) {
      throw new Error('Failed to update document');
    }
    const storedRoom = current.chatRoomId?.trim() || null;
    if (storedRoom) {
      linkedRoom = storedRoom;
    } else {
      const [linked] = await db
        .update(documents)
        .set({ chatRoomId: requestedRoom })
        .where(
          and(
            eq(documents.id, current.id),
            sql`(${documents.chatRoomId} is null or ${documents.chatRoomId} !~ '[^[:space:]]')`,
          ),
        )
        .returning();
      const won = linked?.chatRoomId?.trim() || null;
      if (won) {
        linkedRoom = won;
      } else {
        const [latest] = await db
          .select({ chatRoomId: documents.chatRoomId })
          .from(documents)
          .where(eq(documents.id, current.id))
          .limit(1);
        linkedRoom = latest?.chatRoomId?.trim() || requestedRoom;
      }
    }
  }

  if (otherFields) {
    if (patch.web3ProposalId !== undefined) {
      const [current] = await db
        .select({
          label: documents.label,
          web3ProposalId: documents.web3ProposalId,
        })
        .from(documents)
        .where(eq(documents.slug, slug))
        .limit(1);
      if (current?.label === CORE_CONTRIBUTOR_DOCUMENT_LABEL) {
        const incoming = patch.web3ProposalId;
        const withRoom = <T extends Record<string, unknown>>(row: T) =>
          linkedRoom ? { ...row, chatRoomId: linkedRoom } : row;
        if (typeof incoming !== 'number' || !Number.isSafeInteger(incoming)) {
          delete patch.web3ProposalId;
          if (Object.keys(patch).length === 0) {
            const [full] = await db
              .select()
              .from(documents)
              .where(eq(documents.slug, slug))
              .limit(1);
            if (!full) {
              throw new Error('Failed to update document');
            }
            return withRoom(full);
          }
        } else if (current.web3ProposalId == null) {
          const [claimed] = await db
            .update(documents)
            .set(patch as UpdateAgreementInput)
            .where(
              and(eq(documents.slug, slug), isNull(documents.web3ProposalId)),
            )
            .returning();
          if (claimed) {
            return withRoom(claimed);
          }
          const [latest] = await db
            .select()
            .from(documents)
            .where(eq(documents.slug, slug))
            .limit(1);
          if (!latest) {
            throw new Error('Failed to update document');
          }
          if (
            latest.web3ProposalId != null &&
            latest.web3ProposalId !== incoming
          ) {
            throw new Error(
              'This proposal is already linked to a different on-chain id.',
            );
          }
          delete patch.web3ProposalId;
          if (Object.keys(patch).length === 0) {
            return withRoom(latest);
          }
        } else if (current.web3ProposalId === incoming) {
          delete patch.web3ProposalId;
          if (Object.keys(patch).length === 0) {
            const [full] = await db
              .select()
              .from(documents)
              .where(eq(documents.slug, slug))
              .limit(1);
            if (!full) {
              throw new Error('Failed to update document');
            }
            return withRoom(full);
          }
        } else {
          throw new Error(
            'This proposal is already linked to a different on-chain id.',
          );
        }
      }
    }

    const [updatedAgreement] = await db
      .update(documents)
      .set(patch as UpdateAgreementInput)
      .where(eq(documents.slug, slug))
      .returning();

    if (!updatedAgreement) {
      throw new Error('Failed to update document');
    }
    return linkedRoom
      ? { ...updatedAgreement, chatRoomId: linkedRoom }
      : updatedAgreement;
  }

  const [updatedAgreement] = await db
    .select()
    .from(documents)
    .where(eq(documents.slug, slug))
    .limit(1);
  if (!updatedAgreement) {
    throw new Error('Failed to update document');
  }
  return requestedRoom
    ? { ...updatedAgreement, chatRoomId: linkedRoom ?? requestedRoom }
    : updatedAgreement;
};

export const CORE_CONTRIBUTOR_DELETE_RETRY_ERROR =
  'This core contributor proposal changed while deleting. Retry the request.';

export type CoreContributorOnChainOutcome = 'accepted' | 'open';

export type ReadCoreContributorOnChainOutcome = (args: {
  web3ProposalId: number;
  web3SpaceId: number;
}) => Promise<CoreContributorOnChainOutcome | null>;

async function defaultReadCoreContributorOnChainOutcome({
  web3ProposalId,
  web3SpaceId,
}: {
  web3ProposalId: number;
  web3SpaceId: number;
}): Promise<CoreContributorOnChainOutcome | null> {
  const { fetchProposalOutcomeSetsForSpace } = await import(
    './resolve-document-proposal-status'
  );
  const outcomes = await fetchProposalOutcomeSetsForSpace(web3SpaceId, {
    blockTag: 'latest',
  });
  if (!outcomes) return null;
  if (outcomes.accepted.has(web3ProposalId)) return 'accepted';
  return 'open';
}

export const deleteAgreementBySlug = async (
  { slug }: { slug: string },
  {
    db,
    readCoreContributorOnChainOutcome = defaultReadCoreContributorOnChainOutcome,
  }: {
    db: DatabaseInstance;
    readCoreContributorOnChainOutcome?: ReadCoreContributorOnChainOutcome;
  },
) => {
  const [existing] = await db
    .select({
      id: documents.id,
      web3ProposalId: documents.web3ProposalId,
      spaceId: documents.spaceId,
    })
    .from(documents)
    .where(eq(documents.slug, slug))
    .limit(1);
  if (!existing) {
    throw new Error('Failed to delete agreement');
  }

  const [roleBefore] = await db
    .select({ status: spaceCoreContributors.status })
    .from(spaceCoreContributors)
    .where(eq(spaceCoreContributors.documentId, existing.id))
    .limit(1);
  const checkedWeb3ProposalId =
    roleBefore?.status === 'proposed' &&
    typeof existing.web3ProposalId === 'number'
      ? existing.web3ProposalId
      : null;
  if (checkedWeb3ProposalId != null) {
    if (existing.spaceId == null) {
      throw new Error(
        'Could not verify this core contributor proposal on chain.',
      );
    }
    const [space] = await db
      .select({ web3SpaceId: spaces.web3SpaceId })
      .from(spaces)
      .where(eq(spaces.id, existing.spaceId))
      .limit(1);
    if (space?.web3SpaceId == null) {
      throw new Error(
        'Could not verify this core contributor proposal on chain.',
      );
    }
    const outcome = await readCoreContributorOnChainOutcome({
      web3ProposalId: checkedWeb3ProposalId,
      web3SpaceId: space.web3SpaceId,
    });
    if (outcome == null) {
      throw new Error(
        'Could not verify this core contributor proposal on chain.',
      );
    }
    if (outcome === 'accepted') {
      throw new Error(
        'An accepted core contributor proposal cannot be deleted.',
      );
    }
  }

  const run = async (tx: DatabaseInstance) => {
    // Lock the document first so a concurrent first-id write waits on the
    // same row the link update takes, then lock the role. Role-then-document
    // can deadlock with that write.
    const [locked] = await tx
      .select({
        id: documents.id,
        web3ProposalId: documents.web3ProposalId,
      })
      .from(documents)
      .where(eq(documents.id, existing.id))
      .limit(1)
      .for('update');
    if (!locked) {
      throw new Error('Failed to delete agreement');
    }

    const [role] = await tx
      .select({ status: spaceCoreContributors.status })
      .from(spaceCoreContributors)
      .where(eq(spaceCoreContributors.documentId, existing.id))
      .limit(1)
      .for('update');
    if (role?.status === 'active') {
      throw new Error(
        'An active core contributor role cannot be deleted with this proposal.',
      );
    }
    if (
      role?.status === 'proposed' &&
      typeof locked.web3ProposalId === 'number' &&
      locked.web3ProposalId !== checkedWeb3ProposalId
    ) {
      throw new Error(CORE_CONTRIBUTOR_DELETE_RETRY_ERROR);
    }

    // Compass / quests: restore or drop the proposed card before ON DELETE SET NULL.
    await restoreSpaceContextSectionsAfterWithdrawnProposal(
      { documentId: existing.id },
      { db: tx },
    );
    await deleteUnacceptedProposedQuestByDocumentId(
      { documentId: existing.id },
      { db: tx },
    );

    const deleted = await tx
      .delete(documents)
      .where(eq(documents.slug, slug))
      .returning();

    if (!deleted || deleted.length === 0) {
      throw new Error('Failed to delete agreement');
    }

    return deleted[0];
  };

  const transactional = db as DatabaseInstance & {
    transaction?: <T>(fn: (tx: DatabaseInstance) => Promise<T>) => Promise<T>;
  };
  if (typeof transactional.transaction === 'function') {
    return transactional.transaction(run);
  }
  return run(db);
};

export const createToken = async (
  input: CreateTokenInput,
  { db }: { db: DatabaseInstance },
) => {
  const [token] = await db
    .insert(tokens)
    .values({
      agreementId: input.agreementId,
      spaceId: input.spaceId,
      name: input.name,
      symbol: input.symbol,
      maxSupply: input.maxSupply,
      type: input.type,
      iconUrl: input.iconUrl,
      transferable: input.transferable,
      isVotingToken: input.isVotingToken,
      decayInterval: input.decaySettings?.decayInterval,
      decayPercentage: input.decaySettings?.decayPercentage,
      referencePrice: input.referencePrice
        ? String(input.referencePrice)
        : null,
      referenceCurrency: input.referenceCurrency || null,
    })
    .returning();
  const capital = parseCapitalKey(input.capital);
  if (token?.id != null && capital) {
    await writeTokenCapital(db, token.id, capital);
  }
  return token;
};

export const updateToken = async (
  { agreementId, agreementWeb3Id, address, ...rest }: UpdateTokenInput,
  { db }: { db: DatabaseInstance },
) => {
  let existingToken;
  if (agreementId !== undefined) {
    existingToken = await db
      .select()
      .from(tokens)
      .where(eq(tokens.agreementId, agreementId))
      .execute();
  } else if (agreementWeb3Id !== undefined) {
    existingToken = await db
      .select()
      .from(tokens)
      .where(eq(tokens.agreementWeb3Id, agreementWeb3Id))
      .execute();
  } else if (address !== undefined) {
    existingToken = await db
      .select()
      .from(tokens)
      .where(sql`lower(${tokens.address}) = lower(${address})`)
      .execute();
  } else {
    throw new Error(
      'Either agreementId or agreementWeb3Id or tokenAddress must be provided',
    );
  }

  const lookup =
    agreementId !== undefined
      ? `agreementId: ${agreementId}`
      : agreementWeb3Id !== undefined
      ? `agreementWeb3Id: ${agreementWeb3Id}`
      : `address: ${address}`;

  if (existingToken.length === 0) {
    throw new Error(`No token found with ${lookup}`);
  }

  if (existingToken.length > 1) {
    throw new Error(
      `Multiple tokens found with ${lookup}; refusing ambiguous update`,
    );
  }

  const tokenToUpdate = existingToken[0];
  if (tokenToUpdate === undefined) {
    throw new Error(`No token found with ${lookup}`);
  }

  // Map archiveToken to archived column; omit derived fields not in DB schema
  const {
    archiveToken,
    agreementWeb3IdUpdate,
    capital,
    ...restWithoutDerivedFields
  } = rest;
  const updateDataRaw = {
    ...restWithoutDerivedFields,
    ...(address !== undefined && { address }),
    ...(agreementWeb3IdUpdate !== undefined && {
      agreementWeb3Id: agreementWeb3IdUpdate,
    }),
    ...(archiveToken !== undefined && { archived: archiveToken }),
  } as Partial<InferInsertModel<typeof tokens>>;

  // Convert referencePrice to string if present
  if (updateDataRaw.referencePrice !== undefined) {
    updateDataRaw.referencePrice = String(updateDataRaw.referencePrice);
  }

  const updateData = omitUndefinedValues(
    updateDataRaw as Record<string, unknown>,
  ) as Partial<InferInsertModel<typeof tokens>>;

  const [updated] = await db
    .update(tokens)
    .set(updateData)
    .where(eq(tokens.id, tokenToUpdate.id))
    .returning();

  if (!updated) {
    throw new Error('Failed to update token');
  }

  if (capital !== undefined) {
    await writeTokenCapital(db, tokenToUpdate.id, capital);
  }

  return updated;
};

export const deleteToken = async (
  input: DeleteTokenInput,
  { db }: { db: DatabaseInstance },
) => {
  const [deleted] = await db
    .delete(tokens)
    .where(eq(tokens.id, Number(input.id)))
    .returning();
  return deleted;
};

/** Remove draft token rows left behind when issue-token proposals fail on-chain. */
export const deleteUndeployedTokensByAgreementWeb3Ids = async (
  proposalIds: number[],
  { db }: { db: DatabaseInstance },
) => {
  if (proposalIds.length === 0) {
    return [];
  }

  return db
    .delete(tokens)
    .where(
      and(inArray(tokens.agreementWeb3Id, proposalIds), isNull(tokens.address)),
    )
    .returning();
};

/** Delete undeployed draft rows for a space, optionally scoped to one symbol. */
export const deleteUndeployedDraftTokensForSpace = async (
  {
    spaceId,
    symbol,
  }: {
    spaceId: number;
    symbol?: string;
  },
  { db }: { db: DatabaseInstance },
) => {
  const conditions = [eq(tokens.spaceId, spaceId), isNull(tokens.address)];
  if (symbol?.trim()) {
    conditions.push(sql`lower(${tokens.symbol}) = lower(${symbol.trim()})`);
  }

  return db
    .delete(tokens)
    .where(and(...conditions))
    .returning();
};

export const createTokenUpdate = async (
  input: CreateTokenUpdateInput,
  { db }: { db: DatabaseInstance },
) => {
  const [tokenUpdate] = await db
    .insert(tokenUpdates)
    .values({
      documentId: input.documentId,
      tokenAddress: input.tokenAddress,
      data: input.data,
    })
    .returning();
  return tokenUpdate;
};

export const applyTokenUpdate = async (
  documentId: number,
  { db }: { db: DatabaseInstance },
) => {
  const tokenUpdate = await findTokenUpdateByDocumentId(documentId, { db });
  if (!tokenUpdate) {
    throw new Error(`No token update found for document ${documentId}`);
  }

  const { tokenAddress, data } = tokenUpdate;
  if (!isTokenUpdateData(data)) {
    throw new Error(
      `Invalid token update JSON for document ${documentId}: data failed validation`,
    );
  }
  const tokenUpdateData: TokenUpdateData = data;

  /**
   * Apply pending JSON with patch semantics: only keys present on `data` update columns.
   * Never overwrite `type` / `is_voting_token` / `agreement_id` / `space_id` / `created_at`
   * from proposal JSON (see `buildUpdateTokenInputPatchFromTokenUpdateData`).
   */
  const patch = buildUpdateTokenInputPatchFromTokenUpdateData(tokenUpdateData);

  const updateInput: UpdateTokenInput = {
    ...patch,
    address: tokenAddress,
  };

  const updatedToken = await updateToken(updateInput, { db });

  // Delete the token update record after applying
  await db.delete(tokenUpdates).where(eq(tokenUpdates.documentId, documentId));

  return updatedToken;
};

export const deleteTokenUpdate = async (
  documentId: number,
  { db }: { db: DatabaseInstance },
) => {
  await db.delete(tokenUpdates).where(eq(tokenUpdates.documentId, documentId));
};
