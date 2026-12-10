import 'server-only';
import {
  claimInvestorPurchaseNotification,
  findPersonById,
  type IngestNotifyPayload,
} from '@hypha-platform/core/server';
import {
  notifyInvestorTransferReceived,
  notifyMembersInvestmentReceived,
} from '@hypha-platform/notifications/server';

type DbArg = Parameters<typeof claimInvestorPurchaseNotification>[1];

/**
 * Send received/thank-you mail only after claiming notified_at.
 * A failed send does not clear the claim, so the cron cannot resend.
 */
export async function deliverInvestorDepositNotifications(
  items: IngestNotifyPayload[],
  memberSlugs: string[],
  { db }: DbArg,
): Promise<number> {
  let notified = 0;
  for (const item of items) {
    const claimed = await claimInvestorPurchaseNotification(item.purchase.id, {
      db,
    });
    if (!claimed) continue;
    try {
      if (!item.needsManualMatch && item.purchase.personId != null) {
        const person = await findPersonById(
          { id: item.purchase.personId },
          { db },
        );
        await notifyInvestorTransferReceived({
          slug: person?.slug,
          email: person?.email ?? null,
          receivedAmount: item.purchase.receivedAmount,
          receivedCurrency: item.purchase.receivedCurrency,
        });
      }
      await notifyMembersInvestmentReceived({
        slugs: memberSlugs,
        receivedAmount: item.purchase.receivedAmount,
        receivedCurrency: item.purchase.receivedCurrency,
        intendedAmount: item.purchase.intendedAmount,
        intendedCurrency: item.purchase.intendedCurrency,
        intendedHyphaAmount: item.purchase.intendedHyphaAmount,
        walletAddress: item.purchase.walletAddress,
        needsManualMatch: item.needsManualMatch,
      });
      notified += 1;
    } catch (error) {
      console.error('[buy-hypha] notify failed after claim', {
        purchaseId: item.purchase.id,
        error,
      });
    }
  }
  return notified;
}
