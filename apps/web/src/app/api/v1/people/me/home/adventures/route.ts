import {
  getMemberHomeAdventureDirectory,
  resolveMemberCaller,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * My adventures in full, for the SEE ALL page: every quest the caller is part
 * of, every open milestone they are responsible for and every open task
 * assigned to them. The Home feed gives the first of each only.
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
    const directory = await getMemberHomeAdventureDirectory(
      { personId: caller.person.id },
      { db: caller.db },
    );
    if (!directory) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    return NextResponse.json(directory, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Error loading home adventures:', error);
    return NextResponse.json(
      { error: 'Failed to load adventures' },
      { status: 500 },
    );
  }
}
