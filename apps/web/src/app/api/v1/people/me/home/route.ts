import {
  getMemberHomeFeed,
  resolveMemberCaller,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Stop before the preview/prod function limit so Home can show its retry. */
const HOME_FEED_DEADLINE_MS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The calls window is today plus the coming week; anything wider is refused. */
const MAX_CALLS_WINDOW_MS = 15 * DAY_MS;

function parseInstant(raw: string | null): Date | null {
  if (!raw) return null;
  const time = Date.parse(raw);
  return Number.isFinite(time) ? new Date(time) : null;
}

export async function GET(request: NextRequest) {
  const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const now = new Date();
  const from =
    parseInstant(request.nextUrl.searchParams.get('from')) ??
    new Date(now.getTime() - DAY_MS);
  const to =
    parseInstant(request.nextUrl.searchParams.get('to')) ??
    new Date(from.getTime() + 8 * DAY_MS);
  if (
    to.getTime() <= from.getTime() ||
    to.getTime() - from.getTime() > MAX_CALLS_WINDOW_MS
  ) {
    return NextResponse.json(
      { error: 'Invalid calls window' },
      { status: 400 },
    );
  }

  try {
    const caller = await resolveMemberCaller(authToken);
    if (!caller?.person.id) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    const feed = await Promise.race([
      getMemberHomeFeed(
        {
          personId: caller.person.id,
          callsFrom: from,
          callsTo: to,
          now,
          // Read from `caller.db` a moment ago: the feed does not read the row again.
          person: caller.person,
        },
        { db: caller.db },
      ).finally(() => {
        if (deadlineTimer) clearTimeout(deadlineTimer);
      }),
      new Promise<never>((_, reject) => {
        deadlineTimer = setTimeout(() => {
          reject(
            Object.assign(new Error('home feed deadline'), {
              name: 'TimeoutError',
            }),
          );
        }, HOME_FEED_DEADLINE_MS);
      }),
    ]);
    if (!feed) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    return NextResponse.json(feed, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      console.warn('Member home feed hit the deadline');
      return NextResponse.json(
        { error: 'Home data is taking too long' },
        { status: 503 },
      );
    }
    console.error('Error loading member home feed:', error);
    return NextResponse.json({ error: 'Failed to load home' }, { status: 500 });
  }
}
