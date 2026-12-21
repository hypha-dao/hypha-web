import {
  getMemberHomeRecommendations,
  loadChainMemberSpaces,
  resolveMemberCaller,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const MAX_ITEMS = 24;

function parseLimit(raw: string | null, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.min(parsed, MAX_ITEMS);
}

/**
 * Spaces and open quests outside the caller's own spaces, for the new-member
 * Home. `include=member-spaces` keeps the caller's spaces in, for the open
 * quests directory.
 */
export async function GET(request: NextRequest) {
  const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const caller = await resolveMemberCaller(authToken);
    if (!caller?.person.id) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    const includeMemberSpaces =
      request.nextUrl.searchParams.get('include') === 'member-spaces';
    const memberSpaces = includeMemberSpaces
      ? []
      : await loadChainMemberSpaces(caller.person.address, { db: caller.db });
    const recommendations = await getMemberHomeRecommendations(
      {
        excludeSpaceIds: memberSpaces.map((space) => space.id),
        spaceLimit: parseLimit(request.nextUrl.searchParams.get('spaces'), 3),
        questLimit: parseLimit(request.nextUrl.searchParams.get('quests'), 3),
      },
      { db: caller.db },
    );
    return NextResponse.json(recommendations, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Error loading home recommendations:', error);
    return NextResponse.json(
      { error: 'Failed to load recommendations' },
      { status: 500 },
    );
  }
}
