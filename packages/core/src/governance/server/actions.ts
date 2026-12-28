'use server';

// TODO: #602 Define RLS Policies for Agreement Table
// import { getDb } from '@hypha-platform/core/server';
import { isAddress } from 'ethers';
import {
  createAgreement,
  updateAgreementBySlug,
  deleteAgreementBySlug,
  createToken,
  updateToken,
  deleteToken,
  createTokenUpdate,
  applyTokenUpdate,
  deleteTokenUpdate,
} from './mutations';
import {
  CreateAgreementInput,
  CreateChangeEntryMethodInput,
  UpdateAgreementBySlugInput,
  UpdateAgreementInput,
  UpdateChangeEntryMethodBySlugInput,
  CreateTokenInput,
  UpdateTokenInput,
  DeleteTokenInput,
  CreateTokenUpdateInput,
} from '../types';
// TODO: #602 Define RLS Policies for Agreement Table
import { db } from '@hypha-platform/storage-postgres';
import { normalizeProposalDocumentLabel } from '../proposal-document-label';
import { requireSignedInPerson } from '../../people/server/require-signed-in-person';
import {
  checkRoomLink,
  roomLinkRefusal,
} from '../../matrix/server/room-access';
import {
  pickAgreementUpdateFields,
  pickChangeEntryMethodUpdateFields,
} from '../agreement-update-fields';
import { findProposalOwner } from '../../matrix/server/room-records';
import { assertCanEditProposal } from './assert-can-edit-proposal';
import {
  assertCoreContributorDocumentDeletable,
  stripCoreContributorWeb3ProposalRewrite,
} from '../../space-core-contributors/server/document-guards';
import { readCreationReceiptForLink } from '../../space-core-contributors/server/read-proposal-core-for-link';
import {
  findExchangeDepositEscrowIdsBySpaceId,
  findTokenUpdateByAddress,
  findTokenUpdateByDocumentId,
  findTokenUpdateForSpaceTokenAddress,
} from './queries';

/** A new document has no room yet: one sent by the browser is dropped. */
function withoutRoom<T extends object>(data: T): T {
  const copy: T & { chatRoomId?: unknown } = { ...data };
  delete copy.chatRoomId;
  return copy;
}

export async function createAgreementAction(
  data: CreateAgreementInput,
  { authToken }: { authToken?: string },
) {
  await requireSignedInPerson(authToken, { db });
  const label =
    data.label != null && String(data.label).trim() !== ''
      ? normalizeProposalDocumentLabel(data.label)
      : data.label;
  return createAgreement({ ...withoutRoom(data), label }, { db });
}

/** A proposal may only be given a room made for it that no other record uses. */
async function assertProposalRoomFits(
  slug: string,
  chatRoomId: string | null | undefined,
  personId: number,
) {
  if (!chatRoomId) return;
  const refusal = roomLinkRefusal(
    await checkRoomLink(
      { roomId: chatRoomId, owner: { kind: 'proposal', slug }, personId },
      { db },
    ),
  );
  if (refusal) throw new Error(refusal);
}

export async function updateAgreementBySlugAction(
  data: UpdateAgreementBySlugInput,
  { authToken }: { authToken?: string },
) {
  const person = await requireSignedInPerson(authToken, { db });
  await assertCanEditProposal(
    { slug: data.slug, person, authToken: authToken as string },
    { db },
  );
  // Only the fields a proposal update may carry are written.
  const fields = await stripCoreContributorWeb3ProposalRewrite(
    {
      slug: data.slug,
      fields: pickAgreementUpdateFields(data),
      creationTxHash: data.creationTxHash,
    },
    { db, readCreationReceipt: readCreationReceiptForLink },
  );
  await assertProposalRoomFits(data.slug, fields.chatRoomId, person.id);
  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  return updateAgreementBySlug({ slug: data.slug, ...fields }, { db });
}

export async function deleteAgreementBySlugAction(
  data: { slug: string },
  { authToken }: { authToken?: string },
) {
  const person = await requireSignedInPerson(authToken, { db });
  // No person is the creator of a request a space made.
  const proposal = await findProposalOwner({ documentSlug: data.slug }, { db });
  if (proposal?.creatorId !== person.id) {
    throw new Error('Failed to delete agreement');
  }
  await assertCoreContributorDocumentDeletable({ slug: data.slug }, { db });
  return deleteAgreementBySlug(data, { db });
}

/**
 * Return the set of escrow ids that already have an Exchange-Deposit
 * agreement for the given space. Consumed by the space-page deposit banner
 * to hide itself once a proposal has been created and prevent duplicate
 * submissions.
 */
export async function findExchangeDepositEscrowIdsBySpaceIdAction(
  spaceId: number,
): Promise<string[]> {
  return findExchangeDepositEscrowIdsBySpaceId(spaceId, { db });
}

export async function createChangeEntryMethodAction(
  data: CreateChangeEntryMethodInput,
  { authToken }: { authToken?: string },
) {
  await requireSignedInPerson(authToken, { db });
  return createAgreement(withoutRoom(data), { db });
}

export async function updateChangeEntryMethodBySlugAction(
  data: UpdateChangeEntryMethodBySlugInput,
  { authToken }: { authToken?: string },
) {
  const person = await requireSignedInPerson(authToken, { db });
  await assertCanEditProposal(
    { slug: data.slug, person, authToken: authToken as string },
    { db },
  );
  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  const picked = pickChangeEntryMethodUpdateFields(data);
  const fields = await stripCoreContributorWeb3ProposalRewrite(
    {
      slug: data.slug,
      fields: picked as UpdateAgreementInput,
      creationTxHash: data.creationTxHash,
    },
    { db, readCreationReceipt: readCreationReceiptForLink },
  );
  return updateAgreementBySlug({ slug: data.slug, ...fields }, { db });
}

export async function deleteChangeEntryMethodBySlugAction(
  data: { slug: string },
  { authToken }: { authToken?: string },
) {
  const person = await requireSignedInPerson(authToken, { db });
  // No person is the creator of a request a space made.
  const proposal = await findProposalOwner({ documentSlug: data.slug }, { db });
  if (proposal?.creatorId !== person.id) {
    throw new Error('Failed to delete agreement');
  }
  await assertCoreContributorDocumentDeletable({ slug: data.slug }, { db });
  return deleteAgreementBySlug(data, { db });
}

export async function createTokenAction(
  input: CreateTokenInput,
  { authToken }: { authToken: string },
) {
  await requireSignedInPerson(authToken, { db });
  return createToken(input, { db });
}

export async function updateTokenAction(
  input: UpdateTokenInput,
  { authToken }: { authToken: string },
) {
  await requireSignedInPerson(authToken, { db });

  try {
    const result = await updateToken(input, { db });
    return result;
  } catch (error) {
    console.error('updateTokenAction failed:', error);
    throw error;
  }
}

export async function deleteTokenAction(
  input: DeleteTokenInput,
  { authToken }: { authToken: string },
) {
  await requireSignedInPerson(authToken, { db });
  return deleteToken(input, { db });
}

export async function createTokenUpdateAction(
  input: CreateTokenUpdateInput,
  { authToken }: { authToken: string },
) {
  await requireSignedInPerson(authToken, { db });
  return createTokenUpdate(input, { db });
}

export async function applyTokenUpdateAction(
  documentId: number,
  { authToken }: { authToken: string },
) {
  await requireSignedInPerson(authToken, { db });
  return applyTokenUpdate(documentId, { db });
}

export async function deleteTokenUpdateAction(
  documentId: number,
  { authToken }: { authToken: string },
) {
  await requireSignedInPerson(authToken, { db });
  return deleteTokenUpdate(documentId, { db });
}

export async function getTokenUpdateByAddressAction(
  address: string,
  { authToken }: { authToken: string },
) {
  if (!authToken) throw new Error('authToken is required to get token update');
  if (!address || !isAddress(address)) {
    throw new Error('Invalid address format');
  }
  return findTokenUpdateByAddress(address, { db });
}

export async function getTokenUpdateByDocumentIdAction(
  documentId: number,
  { authToken }: { authToken: string },
) {
  if (!authToken) throw new Error('authToken is required to get token update');
  if (!Number.isFinite(documentId) || documentId < 1) {
    throw new Error('Invalid document id');
  }
  return findTokenUpdateByDocumentId(documentId, { db });
}

export async function getTokenUpdateForSpaceTokenAddressAction(
  spaceId: number,
  tokenAddress: string,
  { authToken }: { authToken: string },
) {
  if (!authToken) throw new Error('authToken is required to get token update');
  if (!Number.isFinite(spaceId) || spaceId < 1) {
    throw new Error('Invalid space id');
  }
  if (!tokenAddress || !isAddress(tokenAddress)) {
    throw new Error('Invalid address format');
  }
  return findTokenUpdateForSpaceTokenAddress(spaceId, tokenAddress, { db });
}
