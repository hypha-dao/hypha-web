import {
  MEMBER_HOME_QUERY_MAX_CHARS,
  MEMBER_HOME_SIGNAL_PAGE_MAX,
  MEMBER_HOME_SIGNAL_PAGE_SIZE,
  memberHomeSignalSort,
  memberHomeSignalTimeFilter,
} from '@hypha-platform/core/member-home-feed';
import {
  decodeMemberHomeSignalCursor,
  getMemberHomeSignalsPage,
  resolveMemberCaller,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
/** More spaces than a member picks on Home; a longer list is refused. */
const MAX_SPACES = 200;
const MAX_TYPE_CHARS = 80;

function refuse(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/**
 * One page of the signed-in member's Latest signals.
 *
 * `sort` (`activity` or `newest`), `cursor` (the `nextCursor` of the page
 * before), `limit`, and the filters: `space` (a slug; repeat it for more),
 * `time` (`all`, `week`, `month`), `type` and `q` (search). The answer has
 * the page, the total of every matching signal and the counts for the
 * filters.
 */
export async function GET(request: NextRequest) {
  const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) return refuse('Unauthorized', 401);

  const params = request.nextUrl.searchParams;
  const sort = memberHomeSignalSort(params.get('sort'));
  const rawCursor = params.get('cursor');
  const cursor = rawCursor
    ? decodeMemberHomeSignalCursor(rawCursor, sort)
    : null;
  if (rawCursor && !cursor) return refuse('Invalid cursor', 400);
  const rawLimit = params.get('limit');
  const limit =
    rawLimit == null ? MEMBER_HOME_SIGNAL_PAGE_SIZE : Number(rawLimit);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MEMBER_HOME_SIGNAL_PAGE_MAX
  ) {
    return refuse('Invalid limit', 400);
  }
  const spaces = params
    .getAll('space')
    .map((slug) => slug.trim())
    .filter(Boolean);
  if (spaces.length > MAX_SPACES) return refuse('Too many spaces', 400);
  const type = (params.get('type') ?? '').trim();
  if (type.length > MAX_TYPE_CHARS) return refuse('Invalid type', 400);

  try {
    const caller = await resolveMemberCaller(authToken);
    if (!caller?.person.id) return refuse('User not found', 404);
    const page = await getMemberHomeSignalsPage(
      {
        personId: caller.person.id,
        sort,
        cursor,
        limit,
        spaces,
        time: memberHomeSignalTimeFilter(params.get('time')),
        type,
        query: (params.get('q') ?? '').slice(0, MEMBER_HOME_QUERY_MAX_CHARS),
      },
      { db: caller.db },
    );
    if (!page) return refuse('User not found', 404);
    return NextResponse.json(page, { headers: NO_STORE });
  } catch (error) {
    console.error('Error loading member home signals:', error);
    return refuse('Failed to load signals', 500);
  }
}
