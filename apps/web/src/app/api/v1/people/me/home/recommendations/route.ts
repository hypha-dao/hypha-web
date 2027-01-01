import {
  getMemberHomeRecommendations,
  loadChainMemberSpaces,
  resolveMemberCaller,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** The spaces Home suggests, without the ones the caller is a member of. */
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
    const memberSpaces = await loadChainMemberSpaces(caller.person.address, {
      db: caller.db,
    });
    const recommendations = await getMemberHomeRecommendations(
      { excludeSpaceIds: memberSpaces.map((space) => space.id) },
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
