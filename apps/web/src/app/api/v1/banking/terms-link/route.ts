import {
  createBankTermsLink,
  connectionFor,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Public endpoint (#2903) — the confirmation token is the authorization. Requests a fresh Bridge
 * terms-of-service page for the contact; the token rides in `redirect_uri`, so Bridge sends them
 * back to `/verify/banking` once they accept. Links are single use, so one is requested per visit.
 */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const record =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const token = record.token;
  const lang = typeof record.lang === 'string' ? record.lang : undefined;

  if (typeof token !== 'string' || !token) {
    return NextResponse.json({ error: 'Missing token' }, { status: 400 });
  }

  try {
    const result = await createBankTermsLink(
      token,
      { lang },
      { db: connectionFor({ actor: { kind: 'service', name: 'banking' } }) },
    );
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, reason: result.reason },
        { status: 400, headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    return NextResponse.json(
      { ok: true, url: result.url },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    console.error(
      'banking/terms-link POST failed:',
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: 'Failed to request the terms link' },
      { status: 500 },
    );
  }
}
