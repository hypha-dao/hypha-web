import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  findSpaceBySlug,
  getSpaceCoreContributorByPersonSlug,
  syncSpaceCoreContributorProposalStatuses,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { canConvertToBigInt } from '@hypha-platform/ui-utils';
import { checkSpaceAccess } from '@web/utils/check-space-access';

type Params = { spaceSlug: string; personSlug: string };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug, personSlug } = await params;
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

    const coreDb = connectionFor({
      actor: { kind: 'service', name: 'space-core-contributors' },
    });
    await syncSpaceCoreContributorProposalStatuses(
      { spaceSlug },
      { db: coreDb },
    );
    const detail = await getSpaceCoreContributorByPersonSlug(
      { spaceSlug, personSlug },
      { db: coreDb },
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
