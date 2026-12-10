import { createHmac, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';
import {
  collectPlatformDeposits,
  connectionFor,
  findPersonById,
  ingestIncomingDeposits,
  listHyphaPlatformMembers,
  recordNotificationsSent,
  resolveHyphaPlatformBankCustomer,
} from '@hypha-platform/core/server';
import {
  notifyInvestorTransferReceived,
  notifyMembersInvestmentReceived,
} from '@hypha-platform/notifications/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Optional Bridge webhook for investor deposits. NOT registered in the Bridge
 * dashboard or Vercel — leave it unused until Vlad enables it. The scheduled
 * poll at `/api/cron/buy-hypha-deposits` is the live path.
 *
 * If `BRIDGE_WEBHOOK_SECRET` is set, the body is checked with HMAC-SHA256
 * against `X-Webhook-Signature` (hex digest), same pattern as Alchemy.
 */
function verifySignature(secret: string, body: string, header: string | null) {
  if (!header) return false;
  const expected = createHmac('sha256', secret)
    .update(body, 'utf8')
    .digest('hex');
  const theirs = Buffer.from(header);
  const ours = Buffer.from(expected);
  return theirs.length === ours.length && timingSafeEqual(theirs, ours);
}

export async function POST(request: Request) {
  const secret = process.env.BRIDGE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: 'BRIDGE_WEBHOOK_SECRET is not configured' },
      { status: 503 },
    );
  }

  const body = await request.text();
  const signature =
    request.headers.get('X-Webhook-Signature') ??
    request.headers.get('webhook-signature');
  if (!verifySignature(secret, body, signature)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const db = connectionFor({ actor: { kind: 'service', name: 'buy-hypha' } });
  try {
    const platform = await resolveHyphaPlatformBankCustomer({ db });
    if (!platform) {
      return NextResponse.json({ ok: true, skipped: 'no-platform-customer' });
    }
    const deposits = await collectPlatformDeposits(platform.providerCustomerId);
    const ingested = await ingestIncomingDeposits(deposits, { db });
    const members = await listHyphaPlatformMembers(
      { spaceSlug: platform.spaceSlug },
      { db },
    );
    const memberSlugs = members.map((member) => member.slug);
    for (const item of ingested.toNotify) {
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
        await recordNotificationsSent(item.purchase.id, { db });
      } catch (error) {
        console.error('[buy-hypha] webhook notify failed', { error });
      }
    }
    return NextResponse.json({ ok: true, scanned: ingested.scanned });
  } catch (error) {
    console.error('[buy-hypha] webhook failed', { error });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
