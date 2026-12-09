import {
  bridgeListTransfers,
  bridgeListVirtualAccountHistory,
  bridgeListVirtualAccounts,
  type BridgeTransferResponse,
  type BridgeVirtualAccountActivity,
} from '../../common/server/bridge-client';
import type { IncomingBankDeposit } from '../match-deposit';

/** Keep paging when Bridge omits `has_more`; stop on an empty page or `false`. */
export function hasAnotherBridgePage(result: {
  has_more?: boolean;
  data: readonly unknown[];
}): boolean {
  return result.data.length > 0 && result.has_more !== false;
}

function transferToDeposit(
  transfer: BridgeTransferResponse,
): IncomingBankDeposit {
  return {
    id: `transfer:${transfer.id}`,
    amount: transfer.amount ?? transfer.receipt?.initial_amount ?? null,
    currency: transfer.currency ?? transfer.source?.currency ?? null,
    state: transfer.state,
    occurredAt: transfer.updated_at ?? transfer.created_at ?? null,
    raw: transfer,
  };
}

function activityToDeposit(
  activity: BridgeVirtualAccountActivity,
): IncomingBankDeposit {
  return {
    id: `activity:${activity.id}`,
    amount: activity.amount ?? null,
    currency: activity.currency ?? null,
    state: activity.type ?? '',
    occurredAt: activity.created_at ?? null,
    raw: activity,
  };
}

async function listAllVirtualAccounts(customerId: string) {
  const accounts = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const result = await bridgeListVirtualAccounts(customerId, {
      limit: 50,
      starting_after: startingAfter,
    });
    accounts.push(...result.data);
    if (!hasAnotherBridgePage(result)) break;
    startingAfter = result.data[result.data.length - 1]?.id;
    if (!startingAfter) break;
  }
  return accounts;
}

async function listAllTransfers(customerId: string) {
  const transfers: BridgeTransferResponse[] = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const result = await bridgeListTransfers(customerId, {
      limit: 50,
      starting_after: startingAfter,
    });
    transfers.push(...result.data);
    if (!hasAnotherBridgePage(result)) break;
    startingAfter = result.data[result.data.length - 1]?.id;
    if (!startingAfter) break;
  }
  return transfers;
}

async function listAllHistory(customerId: string, virtualAccountId: string) {
  const events: BridgeVirtualAccountActivity[] = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const result = await bridgeListVirtualAccountHistory(
      customerId,
      virtualAccountId,
      { limit: 50, starting_after: startingAfter },
    );
    events.push(...result.data);
    if (!hasAnotherBridgePage(result)) break;
    startingAfter = result.data[result.data.length - 1]?.id;
    if (!startingAfter) break;
  }
  return events;
}

export async function collectPlatformDeposits(
  customerId: string,
): Promise<IncomingBankDeposit[]> {
  const deposits: IncomingBankDeposit[] = [];
  const transfers = await listAllTransfers(customerId);
  for (const transfer of transfers) {
    deposits.push(transferToDeposit(transfer));
  }

  const accounts = await listAllVirtualAccounts(customerId);
  for (const account of accounts) {
    const history = await listAllHistory(customerId, account.id);
    for (const event of history) {
      deposits.push(activityToDeposit(event));
    }
  }

  return deposits;
}
