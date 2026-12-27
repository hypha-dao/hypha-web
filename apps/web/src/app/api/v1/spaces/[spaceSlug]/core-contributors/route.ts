import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  syncSpaceCoreContributorProposalStatuses,
} from '@hypha-platform/core/server';

type Params = { spaceSlug: string };

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
  try {
    const overview = await syncSpaceCoreContributorProposalStatuses(
      { spaceSlug },
      {
        db: connectionFor({
          actor: { kind: 'service', name: 'space-core-contributors' },
        }),
      },
    );
    if (!overview) {
      return NextResponse.json({ error: 'Space not found' }, { status: 404 });
    }
    return NextResponse.json(overview);
  } catch (error) {
    console.error('[space-core-contributors.list] failed', error);
    return NextResponse.json(
      { error: 'Failed to load core contributors' },
      { status: 500 },
    );
  }
}
