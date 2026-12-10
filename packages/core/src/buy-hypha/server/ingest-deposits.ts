import type { DatabaseInstance } from '../../common/server/types';
import type { InvestorBankTransferPurchase } from '../investor-purchase';
import {
  extractTransferReference,
  isSettledDepositState,
  normalizeDepositCurrency,
  type IncomingBankDeposit,
} from '../match-deposit';
import {
  insertUnmatchedInvestorDeposit,
  markInvestorPurchaseNotified,
  markInvestorPurchaseReceived,
} from './mutations';
import {
  findInvestorPurchaseByBridgeActivityId,
  findInvestorPurchaseByReference,
} from './queries';

export type IngestNotifyKind = 'investor-received' | 'members-received';

export type IngestNotifyPayload = {
  purchase: InvestorBankTransferPurchase;
  needsManualMatch: boolean;
};

export type IngestDepositsResult = {
  scanned: number;
  received: number;
  unmatched: number;
  skipped: number;
  toNotify: IngestNotifyPayload[];
};

export async function ingestIncomingDeposits(
  deposits: IncomingBankDeposit[],
  { db }: { db: DatabaseInstance },
): Promise<IngestDepositsResult> {
  const result: IngestDepositsResult = {
    scanned: deposits.length,
    received: 0,
    unmatched: 0,
    skipped: 0,
    toNotify: [],
  };

  for (const deposit of deposits) {
    if (!isSettledDepositState(deposit.state)) {
      result.skipped += 1;
      continue;
    }

    const existing = await findInvestorPurchaseByBridgeActivityId(
      { bridgeActivityId: deposit.id },
      { db },
    );
    if (existing) {
      // This Bridge activity is already stored. Never match or email it again.
      result.skipped += 1;
      continue;
    }

    const reference = extractTransferReference(deposit.raw);
    const pending = reference
      ? await findInvestorPurchaseByReference(
          { transferReference: reference },
          { db },
        )
      : null;
    const receivedAt = deposit.occurredAt
      ? new Date(deposit.occurredAt)
      : new Date();
    const amount = deposit.amount;
    const currency = normalizeDepositCurrency(deposit.currency);

    if (pending?.status === 'pending' && pending.personId != null) {
      const updated = await markInvestorPurchaseReceived(
        {
          id: pending.id,
          bridgeActivityId: deposit.id,
          receivedAmount: amount,
          receivedCurrency: currency,
          receivedAt,
        },
        { db },
      );
      if (!updated) {
        result.skipped += 1;
        continue;
      }
      result.received += 1;
      result.toNotify.push({ purchase: updated, needsManualMatch: false });
      continue;
    }

    const unmatched = await insertUnmatchedInvestorDeposit(
      {
        bridgeActivityId: deposit.id,
        receivedAmount: amount,
        receivedCurrency: currency,
        transferReference: reference,
        receivedAt,
      },
      { db },
    );
    if (!unmatched) {
      result.skipped += 1;
      continue;
    }
    result.unmatched += 1;
    result.toNotify.push({ purchase: unmatched, needsManualMatch: true });
  }

  return result;
}

/** Atomically claims the notify slot. Returns false if already notified. */
export async function claimInvestorPurchaseNotification(
  purchaseId: string,
  { db }: { db: DatabaseInstance },
  now: Date = new Date(),
): Promise<boolean> {
  return markInvestorPurchaseNotified(
    { id: purchaseId, notifiedAt: now },
    { db },
  );
}

/** @deprecated Use claimInvestorPurchaseNotification. */
export async function recordNotificationsSent(
  purchaseId: string,
  { db }: { db: DatabaseInstance },
  now: Date = new Date(),
): Promise<boolean> {
  return claimInvestorPurchaseNotification(purchaseId, { db }, now);
}
