import {
  resolveMemberCaller,
  savePersonHomeLayout,
} from '@hypha-platform/core/server';
import { homeLayoutSchema } from '@hypha-platform/core/home-layout';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

/** `{ layout: {...} }` saves a layout; `{ layout: null }` resets to the default. */
const bodySchema = z.object({ layout: homeLayoutSchema.nullable() });

const answer = (body: unknown, status: number) =>
  NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });

/**
 * Save the signed-in person's own Home layout. The person comes from the
 * token only; the body cannot name another one.
 */
export async function PATCH(request: NextRequest) {
  const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) return answer({ error: 'Unauthorized' }, 401);

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return answer({ error: 'Invalid JSON body' }, 400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return answer({ error: 'Invalid layout' }, 400);

  try {
    const caller = await resolveMemberCaller(authToken);
    if (!caller?.person.id) return answer({ error: 'User not found' }, 404);
    const layout = await savePersonHomeLayout(
      { personId: caller.person.id, layout: parsed.data.layout },
      { db: caller.db },
    );
    if (!layout) return answer({ error: 'User not found' }, 404);
    return answer({ layout, saved: parsed.data.layout !== null }, 200);
  } catch (error) {
    console.error(
      'Error saving home layout:',
      error instanceof Error ? error.message : 'unknown error',
    );
    return answer({ error: 'Failed to save layout' }, 500);
  }
}
