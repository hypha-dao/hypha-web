import { and, eq, isNull } from 'drizzle-orm';
import {
  investorBankTransfers,
  type InvestorBankTransfer,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { isUniqueViolation } from '../../common/server/unique-violation';
import { createTransferReference } from '../investor-purchase';
import type { InvestorBankTransferPurchase } from '../investor-purchase';
import { mapInvestorBankTransfer } from './map-purchase';
import { findInvestorPurchaseByPersonId } from './queries';

function returningRow(query: { returning(): unknown }) {
  return (
    query as unknown as {
      returning(): Promise<InvestorBankTransfer[]>;
    }
  ).returning();
}

export async function ensurePendingInvestorPurchase(
  { personId }: { personId: number },
  { db }: DbConfig,
): Promise<InvestorBankTransferPurchase> {
  // findInvestorPurchaseByPersonId only returns the open pending row.
  // After a purchase is received, this inserts a new pending row with a
  // fresh HYPHA-XXXXXXXX so the person can invest again.
  const existing = await findInvestorPurchaseByPersonId({ personId }, { db });
  if (existing) return existing;

  const now = new Date();
  try {
    const [row] = await returningRow(
      db.insert(investorBankTransfers).values({
        personId,
        transferReference: createTransferReference(),
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      }),
    );
    if (!row) {
      throw new Error('Failed to create investor purchase');
    }
    return mapInvestorBankTransfer(row);
  } catch (error) {
    if (isUniqueViolation(error, 'investor_bank_transfers_person_id_unique')) {
      const raced = await findInvestorPurchaseByPersonId({ personId }, { db });
      if (raced) return raced;
    }
    throw error;
  }
}

export async function submitInvestorPurchase(
  {
    personId,
    walletAddress,
    intendedAmount,
    intendedCurrency,
    intendedHyphaAmount,
    intendedEurUsdRate,
  }: {
    personId: number;
    walletAddress: string;
    intendedAmount: string;
    intendedCurrency: string;
    intendedHyphaAmount: string | null;
    intendedEurUsdRate?: string | null;
  },
  { db }: DbConfig,
): Promise<InvestorBankTransferPurchase> {
  const now = new Date();
  const [row] = await returningRow(
    db
      .update(investorBankTransfers)
      .set({
        walletAddress,
        intendedAmount,
        intendedCurrency,
        intendedHyphaAmount,
        intendedEurUsdRate: intendedEurUsdRate ?? null,
        submittedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(investorBankTransfers.personId, personId),
          eq(investorBankTransfers.status, 'pending'),
        ),
      ),
  );
  if (!row) {
    throw new Error('Investor purchase not found');
  }
  return mapInvestorBankTransfer(row);
}

export async function markInvestorPurchaseReceived(
  {
    id,
    bridgeActivityId,
    receivedAmount,
    receivedCurrency,
    receivedAt,
  }: {
    id: string;
    bridgeActivityId: string;
    receivedAmount: string | null;
    receivedCurrency: string | null;
    receivedAt: Date;
  },
  { db }: DbConfig,
): Promise<InvestorBankTransferPurchase | null> {
  try {
    const [row] = await returningRow(
      db
        .update(investorBankTransfers)
        .set({
          status: 'received',
          bridgeActivityId,
          receivedAmount,
          receivedCurrency,
          receivedAt,
          updatedAt: receivedAt,
        })
        .where(
          and(
            eq(investorBankTransfers.id, id),
            eq(investorBankTransfers.status, 'pending'),
            isNull(investorBankTransfers.bridgeActivityId),
          ),
        ),
    );
    return row ? mapInvestorBankTransfer(row) : null;
  } catch (error) {
    if (
      isUniqueViolation(error, 'investor_bank_transfers_bridge_activity_unique')
    ) {
      return null;
    }
    throw error;
  }
}

export async function insertUnmatchedInvestorDeposit(
  {
    bridgeActivityId,
    receivedAmount,
    receivedCurrency,
    transferReference,
    receivedAt,
  }: {
    bridgeActivityId: string;
    receivedAmount: string | null;
    receivedCurrency: string | null;
    transferReference: string | null;
    receivedAt: Date;
  },
  { db }: DbConfig,
): Promise<InvestorBankTransferPurchase | null> {
  try {
    const [row] = await returningRow(
      db.insert(investorBankTransfers).values({
        personId: null,
        walletAddress: null,
        transferReference,
        status: 'unmatched',
        receivedAmount,
        receivedCurrency,
        bridgeActivityId,
        receivedAt,
        createdAt: receivedAt,
        updatedAt: receivedAt,
      }),
    );
    return row ? mapInvestorBankTransfer(row) : null;
  } catch (error) {
    if (
      isUniqueViolation(error, 'investor_bank_transfers_bridge_activity_unique')
    ) {
      return null;
    }
    throw error;
  }
}

export async function markInvestorPurchaseNotified(
  { id, notifiedAt }: { id: string; notifiedAt: Date },
  { db }: DbConfig,
): Promise<boolean> {
  const [row] = await returningRow(
    db
      .update(investorBankTransfers)
      .set({ notifiedAt, updatedAt: notifiedAt })
      .where(
        and(
          eq(investorBankTransfers.id, id),
          isNull(investorBankTransfers.notifiedAt),
        ),
      ),
  );
  return Boolean(row);
}
