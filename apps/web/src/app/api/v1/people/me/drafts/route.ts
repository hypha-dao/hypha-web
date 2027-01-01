import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  listMyDrafts,
  resolvePersonFromAuthToken,
} from '@hypha-platform/core/server';

/**
 * The signed-in person's own drafts, quest drafts and proposal drafts together, newest first.
 * `lang` sets the language segment of each `resumeUrl`; `limit` caps the list.
 */
export async function GET(request: NextRequest) {
  const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const person = await resolvePersonFromAuthToken(authToken);
    if (!person?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const search = request.nextUrl.searchParams;
    const rawLimit = Number(search.get('limit'));
    const lang = search.get('lang');
    const drafts = await listMyDrafts(
      {
        personId: person.id,
        lang: lang && /^[a-z]{2}$/.test(lang) ? lang : undefined,
        limit:
          Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : undefined,
      },
      {
        db: connectionFor({ actor: { kind: 'service', name: 'my-drafts' } }),
      },
    );
    return NextResponse.json({ drafts });
  } catch (error) {
    console.error('[my-drafts.list] failed', error);
    return NextResponse.json(
      { error: 'Failed to load drafts' },
      { status: 500 },
    );
  }
}
