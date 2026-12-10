import { NextResponse } from 'next/server';
import {
  collectPlatformDeposits,
  connectionFor,
  ingestIncomingDeposits,
  listHyphaPlatformMembers,
  resolveHyphaPlatformBankCustomer,
} from '@hypha-platform/core/server';

import { assertCronAuth } from '../_lib/assert-cron-auth';
import { deliverInvestorDepositNotifications } from '@web/lib/buy-hypha/deliver-received-notifications';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Poll Bridge for Hypha Platform deposits and match HYPHA-XXXXXXXX references.
 * Vercel Cron: GET with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;

  const db = connectionFor({ actor: { kind: 'service', name: 'buy-hypha' } });

  try {
    const platform = await resolveHyphaPlatformBankCustomer({ db });
    if (!platform) {
      return NextResponse.json({
        ok: true,
        skipped: 'no-platform-customer',
      });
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
      received: ingested.received,
      unmatched: ingested.unmatched,
      skipped: ingested.skipped,
      notified,
    });
  } catch (error) {
    console.error('[buy-hypha] deposit poll failed', { error });
    return NextResponse.json(
      { ok: false, error: 'poll failed' },
      { status: 500 },
    );
  }
}
