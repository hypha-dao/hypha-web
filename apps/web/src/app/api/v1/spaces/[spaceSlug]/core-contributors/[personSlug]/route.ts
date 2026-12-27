import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  getSpaceCoreContributorByPersonSlug,
  syncSpaceCoreContributorProposalStatuses,
} from '@hypha-platform/core/server';

type Params = { spaceSlug: string; personSlug: string };

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, personSlug } = await params;
  try {
    const db = connectionFor({
      actor: { kind: 'service', name: 'space-core-contributors' },
    });
    await syncSpaceCoreContributorProposalStatuses({ spaceSlug }, { db });
    const detail = await getSpaceCoreContributorByPersonSlug(
      { spaceSlug, personSlug },
      { db },
    );
    if (!detail) {
      return NextResponse.json(
        { error: 'Core contributor not found' },
        { status: 404 },
      );
    }
    return NextResponse.json(detail);
  } catch (error) {
    console.error('[space-core-contributors.detail] failed', error);
    return NextResponse.json(
      { error: 'Failed to load core contributor' },
      { status: 500 },
    );
  }
}
