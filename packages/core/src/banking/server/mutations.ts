import type { DbConfig } from '../../common/server/types';
import type { BankEntityType, BankProvider } from '../types';
import { and, eq } from 'drizzle-orm';

import {
  bankCustomers,
  type BankCustomer,
  type BankCustomerRequestedRails,
} from '@hypha-platform/storage-postgres';

export type InsertBankCustomerInput = {
  entityType: BankEntityType;
  provider: BankProvider;
  /** Null while an email-ownership confirmation is pending (#2288) — no KYC link exists yet. */
  providerCustomerId: string | null;
  providerKycLinkId: string | null;
  /** Set only while a confirmation is pending; unset (undefined) for a direct/bypass create. */
  jwtNonce?: string;
  requestedRails: BankCustomerRequestedRails;
} & (
  | { spaceId: number; personId?: undefined }
  | { spaceId?: undefined; personId: number }
);

export const insertBankCustomer = async (
  input: InsertBankCustomerInput,
  { db }: DbConfig,
): Promise<BankCustomer> => {
  const [row] = await db.insert(bankCustomers).values(input).returning();

  if (!row) {
    throw new Error('Failed to insert bank customer');
  }

  return row;
};

export type UpdateBankCustomerInput = {
  id: number;
  providerCustomerId?: string | null;
  providerKycLinkId?: string;
  requestedRails?: BankCustomerRequestedRails;
  /** Pass `null` to clear (confirmation finalized), a uuid to rotate (resend, D3), or omit to leave as-is. */
  jwtNonce?: string | null;
};

/**
 * Atomically claims a pending row for confirmation (#2288): replaces `jwt_nonce` with the caller's
 * `claimId` only if it still matches `expectedNonce`. Returns `null` if it doesn't (already
 * claimed by a concurrent confirmation, or rotated by a resend) — the caller must treat that as an
 * invalid confirmation rather than proceeding to call the provider twice for the same row.
 *
 * `claimId` is a fresh UUID the caller keeps for the rest of the request: finalize and release act
 * only while the row still holds it, so one claim can never complete or undo another.
 */
export const claimBankCustomerForConfirmation = async (
  {
    id,
    expectedNonce,
    claimId,
  }: { id: number; expectedNonce: string; claimId: string },
  { db }: DbConfig,
): Promise<BankCustomer | null> => {
  const [row] = await db
    .update(bankCustomers)
    .set({ jwtNonce: claimId, updatedAt: new Date() })
    .where(
      and(eq(bankCustomers.id, id), eq(bankCustomers.jwtNonce, expectedNonce)),
    )
    .returning();

  return row ?? null;
};

export type FinalizeClaimedBankCustomerInput = {
  id: number;
  claimId: string;
  providerCustomerId: string;
  requestedRails: BankCustomerRequestedRails;
};

/**
 * Persists a successful provider call for a claimed row (#2288 confirm path), only while the row
 * still holds this claim. Returns `null` if a resend rotated `jwt_nonce` in the meantime, whether
 * or not the new link has been claimed too: the caller must not report success in that case, even
 * though the provider call itself already succeeded. This recheck-at-write, not just
 * recheck-at-read, is the actual fix for the race.
 */
export const finalizeClaimedBankCustomer = async (
  input: FinalizeClaimedBankCustomerInput,
  { db }: DbConfig,
): Promise<BankCustomer | null> => {
  const [row] = await db
    .update(bankCustomers)
    .set({
      providerCustomerId: input.providerCustomerId,
      requestedRails: input.requestedRails,
      jwtNonce: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(bankCustomers.id, input.id),
        eq(bankCustomers.jwtNonce, input.claimId),
      ),
    )
    .returning();

  return row ?? null;
};

/**
 * Releases a claim after a failed provider call (#2288 confirm path), restoring `jwt_nonce` so the
 * same link (or a resend) can retry — only while the row still holds this claim. If a resend
 * already rotated it, this is a no-op: restoring the *old* nonce would silently undo that resend.
 */
export const releaseBankCustomerClaim = async (
  {
    id,
    claimId,
    restoreNonce,
  }: { id: number; claimId: string; restoreNonce: string },
  { db }: DbConfig,
): Promise<void> => {
  await db
    .update(bankCustomers)
    .set({ jwtNonce: restoreNonce, updatedAt: new Date() })
    .where(and(eq(bankCustomers.id, id), eq(bankCustomers.jwtNonce, claimId)))
    .execute();
};

export const updateBankCustomer = async (
  input: UpdateBankCustomerInput,
  { db }: DbConfig,
): Promise<BankCustomer> => {
  const patch: Partial<typeof bankCustomers.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.providerCustomerId !== undefined) {
    patch.providerCustomerId = input.providerCustomerId;
  }
  if (input.providerKycLinkId !== undefined) {
    patch.providerKycLinkId = input.providerKycLinkId;
  }
  if (input.requestedRails !== undefined) {
    patch.requestedRails = input.requestedRails;
  }
  if (input.jwtNonce !== undefined) {
    patch.jwtNonce = input.jwtNonce;
  }

  const [row] = await db
    .update(bankCustomers)
    .set(patch)
    .where(eq(bankCustomers.id, input.id))
    .returning();

  if (!row) {
    throw new Error('Failed to update bank customer');
  }

  return row;
};
