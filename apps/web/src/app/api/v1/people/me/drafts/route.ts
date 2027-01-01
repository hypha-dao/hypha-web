import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  listMyDrafts,
  MY_DRAFTS_SPACES_MAX,
  resolvePersonFromAuthToken,
} from '@hypha-platform/core/server';

/**
 * The signed-in person's own drafts, quest drafts and proposal drafts together, newest first.
 * `lang` sets the language segment of each `resumeUrl`; `limit` caps the list; `space` (a slug;
 * repeat it for more) keeps only the person's drafts in those spaces, and the limit then counts
 * within them.
 */
export async function GET(request: NextRequest) {
  const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const spaces = [
    ...new Set(
      request.nextUrl.searchParams
        .getAll('space')
        .map((slug) => slug.trim())
        .filter(Boolean),
    ),
  ];
  if (spaces.length > MY_DRAFTS_SPACES_MAX) {
    return NextResponse.json({ error: 'Too many spaces' }, { status: 400 });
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
        // No `space` at all: every space. Only blank ones: the same.
        spaceSlugs: spaces.length > 0 ? spaces : undefined,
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
