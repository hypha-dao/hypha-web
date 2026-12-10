import { createHmac, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';
import {
  collectPlatformDeposits,
  connectionFor,
  ingestIncomingDeposits,
  listHyphaPlatformMembers,
  resolveHyphaPlatformBankCustomer,
} from '@hypha-platform/core/server';

import { deliverInvestorDepositNotifications } from '@web/lib/buy-hypha/deliver-received-notifications';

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
    const notified = await deliverInvestorDepositNotifications(
      ingested.toNotify,
      memberSlugs,
      { db },
    );
    return NextResponse.json({
      ok: true,
      scanned: ingested.scanned,
      notified,
    });
  } catch (error) {
    console.error('[buy-hypha] webhook failed', { error });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
