import { NextRequest, NextResponse } from 'next/server';
import {
  findSpaceShellBySlug,
  getSpaceMembersForHttpApi,
  readEnergyCommunityMemberAddresses,
  spaceMembersHttpPaginationQuerySchema,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { canConvertToBigInt } from '@hypha-platform/ui-utils';
import { checkSpaceAccess } from '@web/utils/check-space-access';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ spaceSlug: string }> },
) {
  const { spaceSlug } = await params;

  try {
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

    const url = new URL(request.url);
    const pagination = spaceMembersHttpPaginationQuerySchema.parse({
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
    });
    const searchTerm = url.searchParams.get('searchTerm') || undefined;
    const personSlug = url.searchParams.get('personSlug') || undefined;
    const energySharingOnly =
      url.searchParams.get('energySharingOnly') === 'true';
    const includeDelegates =
      url.searchParams.get('includeDelegates') === 'true';

    let energyMemberAddresses: ReadonlySet<string> | undefined;
    if (energySharingOnly) {
      const energyMembers = await readEnergyCommunityMemberAddresses(
        spaceSlug,
        { db },
      );
      if (energyMembers.status === 'ok') {
        energyMemberAddresses = energyMembers.addresses;
      }
    }

    let roster;
    try {
      roster = await getSpaceMembersForHttpApi(
        {
          spaceSlug,
          page: pagination.page,
          pageSize: pagination.pageSize,
          searchTerm,
          personSlug,
          energyMemberAddresses,
          includeDelegates,
        },
        { db },
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : err &&
            typeof err === 'object' &&
            'shortMessage' in err &&
            typeof (err as { shortMessage?: unknown }).shortMessage === 'string'
          ? (err as { shortMessage: string }).shortMessage
          : String(err);
      if (msg.includes('rate limit') || msg.includes('429')) {
        console.warn('Rate limit exceeded in getSpaceMembersForHttpApi:', msg);
        return NextResponse.json(
          {
            error: 'External API rate limit exceeded. Please try again later.',
          },
          { status: 503 },
        );
      }
      throw err;
    }

    if (!roster.found) {
      return NextResponse.json(
        { error: 'Space roster unavailable for this slug.' },
        { status: 404 },
      );
    }

    return NextResponse.json({
      persons: roster.persons,
      spaces: roster.spaces,
    });
  } catch (error) {
    console.error('Failed to fetch members:', error);
    return NextResponse.json(
      { error: 'Failed to fetch members.' },
      { status: 500 },
    );
  }
}
