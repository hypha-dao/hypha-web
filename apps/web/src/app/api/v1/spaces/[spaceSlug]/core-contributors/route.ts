import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  findSpaceBySlug,
  syncSpaceCoreContributorProposalStatuses,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { canConvertToBigInt } from '@hypha-platform/ui-utils';
import { checkSpaceAccess } from '@web/utils/check-space-access';

type Params = { spaceSlug: string };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
  try {
    const space = await findSpaceBySlug({ slug: spaceSlug }, { db });
    if (!space) {
      return NextResponse.json({ error: 'Space not found' }, { status: 404 });
    }

    if (space.web3SpaceId && canConvertToBigInt(space.web3SpaceId)) {
      const { hasAccess, response } = await checkSpaceAccess(
        request,
        space.web3SpaceId as number,
      );
      if (!hasAccess && response) {
        return response;
      }
    }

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
