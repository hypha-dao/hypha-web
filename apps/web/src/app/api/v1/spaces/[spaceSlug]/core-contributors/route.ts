import { NextRequest, NextResponse } from 'next/server';
import {
  connectionFor,
  findSpaceShellBySlug,
  listSpaceCoreContributorLatestUpdateTimes,
  syncSpaceCoreContributorProposalStatuses,
  type SpaceCoreContributorsOverview,
} from '@hypha-platform/core/server';
import { canConvertToBigInt } from '@hypha-platform/ui-utils';
import { checkSpaceAccess } from '@web/utils/check-space-access';

type Params = { spaceSlug: string };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
) {
  const { spaceSlug } = await params;
  try {
    const db = connectionFor({
      actor: { kind: 'service', name: 'space-core-contributors' },
    });
    const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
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
      { db },
    );
    if (!overview) {
      return NextResponse.json({ error: 'Space not found' }, { status: 404 });
    }
    // One grouped read for the whole space, after the access check above:
    // the overview widget shows who posted an update most recently.
    const latestUpdateAtByPersonId =
      await listSpaceCoreContributorLatestUpdateTimes(
        { spaceId: space.id },
        { db },
      );
    return NextResponse.json({
      ...overview,
      latestUpdateAtByPersonId,
    } satisfies SpaceCoreContributorsOverview);
  } catch (error) {
    console.error('[space-core-contributors.list] failed', error);
    return NextResponse.json(
      { error: 'Failed to load core contributors' },
      { status: 500 },
    );
  }
}
