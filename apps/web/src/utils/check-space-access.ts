import { NextRequest, NextResponse } from 'next/server';
import {
  publicClient,
  getSpaceVisibility,
  isMember as isMemberConfig,
  getSpaceDetails,
  getDelegatesForSpace,
  getDelegators,
} from '@hypha-platform/core/client';
import {
  findSelf,
  getDb,
  web3Client,
  findSpaceByWeb3Id,
  findAllOrganizationSpacesForNodeById,
} from '@hypha-platform/core/server';

export enum TransparencyLevel {
  PUBLIC = 0,
  NETWORK = 1,
  ORGANISATION = 2,
  SPACE = 3,
}

export type CheckSpaceAccessResult = {
  hasAccess: boolean;
  response?: NextResponse;
  userAddress?: `0x${string}`;
  authToken?: string;
};

const VISIBILITY_CACHE_TTL_MS = 30_000;

/**
 * Most spaces remembered at once. Past it the entries that ran out are
 * dropped, then the oldest: the cache cannot grow with the number of spaces
 * a long-lived server has been asked about.
 */
export const VISIBILITY_CACHE_MAX_ENTRIES = 1_000;

async function fetchSpaceVisibility(spaceIdBigInt: bigint) {
  return web3Client.readContract(
    getSpaceVisibility({ spaceId: spaceIdBigInt }),
  );
}

type SpaceVisibility = Awaited<ReturnType<typeof fetchSpaceVisibility>>;

const visibilityCache = new Map<
  string,
  {
    expiresAt: number;
    visibility: SpaceVisibility;
    /** Order in which the read that produced this entry was started. */
    readSeq: number;
  }
>();

/** Counts chain reads as they start: a later number is a later read. */
let visibilityReadSeq = 0;

function spaceAccessLevel(visibility: SpaceVisibility): TransparencyLevel {
  return Number(
    'access' in visibility ? visibility.access : visibility[1],
  ) as TransparencyLevel;
}

function rememberSpaceVisibility(
  cacheKey: string,
  visibility: SpaceVisibility,
  now: number,
  readSeq: number,
) {
  // Reads of one space can overlap and finish out of order. An answer from a
  // read that started earlier must not replace one from a read that started
  // later: it could put PUBLIC back over a space that is now restricted.
  const existing = visibilityCache.get(cacheKey);
  if (existing && existing.readSeq > readSeq) return;
  // Re-inserted, so the map stays ordered from oldest to newest read.
  visibilityCache.delete(cacheKey);
  if (visibilityCache.size >= VISIBILITY_CACHE_MAX_ENTRIES) {
    for (const [key, entry] of visibilityCache) {
      if (entry.expiresAt <= now) visibilityCache.delete(key);
    }
  }
  while (visibilityCache.size >= VISIBILITY_CACHE_MAX_ENTRIES) {
    const oldest = visibilityCache.keys().next();
    if (oldest.done) break;
    visibilityCache.delete(oldest.value);
  }
  visibilityCache.set(cacheKey, {
    expiresAt: now + VISIBILITY_CACHE_TTL_MS,
    visibility,
    readSeq,
  });
}

/**
 * The space's visibility as the chain reported it, at most
 * `VISIBILITY_CACHE_TTL_MS` ago. Only this one read is remembered, under the
 * space's own id, exactly as the chain returned it: a level is never derived,
 * raised or shared between spaces, and nothing about a person (membership,
 * delegation, identity) is ever cached. A space that is not PUBLIC goes
 * through every check below on every request.
 *
 * A PUBLIC space is remembered too. Its visibility is the only chain read its
 * requests make, so before this every request to a public space paid one
 * uncached read on Base. The cost: a space changed from PUBLIC to restricted
 * is still answered as PUBLIC by this server until its entry runs out, up to
 * `VISIBILITY_CACHE_TTL_MS` after the change. A caller that must not see that
 * window passes `freshVisibility`.
 */
async function readSpaceVisibility(
  spaceIdBigInt: bigint,
  fresh: boolean,
): Promise<SpaceVisibility> {
  const cacheKey = spaceIdBigInt.toString();
  const cached = fresh ? undefined : visibilityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.visibility;
  }

  visibilityReadSeq += 1;
  const readSeq = visibilityReadSeq;
  const visibility = await fetchSpaceVisibility(spaceIdBigInt);
  rememberSpaceVisibility(cacheKey, visibility, Date.now(), readSeq);
  return visibility;
}

export function resetSpaceVisibilityCacheForTests() {
  visibilityCache.clear();
}

export function spaceVisibilityCacheSizeForTests(): number {
  return visibilityCache.size;
}

/**
 * Checks if the user has access to a space based on the transparency matrix.
 * This function enforces server-side authorization for space data.
 *
 * @param request - The incoming NextRequest
 * @param spaceId - The web3 space ID to check access for
 * @param options.freshVisibility - Skip the 30s visibility cache, so a space
 *   that just became restricted is enforced immediately
 * @returns Object with hasAccess boolean and optional error response
 */
export async function checkSpaceAccess(
  request: NextRequest,
  spaceId: number | bigint,
  options: { freshVisibility?: boolean } = {},
): Promise<CheckSpaceAccessResult> {
  try {
    const spaceIdBigInt =
      typeof spaceId === 'number' ? BigInt(spaceId) : spaceId;

    const visibility = await readSpaceVisibility(
      spaceIdBigInt,
      options.freshVisibility ?? false,
    );

    const accessLevel = spaceAccessLevel(visibility);

    if (accessLevel === TransparencyLevel.PUBLIC) {
      return { hasAccess: true };
    }

    const authToken = request.headers.get('Authorization')?.split(' ')[1];

    if (!authToken) {
      return {
        hasAccess: false,
        response: NextResponse.json(
          {
            error: 'Authentication required',
            message: 'This space requires authentication to access its data.',
          },
          { status: 401 },
        ),
      };
    }

    const db = getDb({ authToken });
    const person = await findSelf({ db });

    if (!person?.address) {
      return {
        hasAccess: false,
        response: NextResponse.json(
          {
            error: 'Invalid authentication',
            message: 'Could not verify your identity.',
          },
          { status: 401 },
        ),
      };
    }

    const userAddress = person.address as `0x${string}`;

    if (accessLevel === TransparencyLevel.NETWORK) {
      return { hasAccess: true, userAddress, authToken };
    }

    const isMemberResult = await web3Client.readContract(
      isMemberConfig({
        spaceId: spaceIdBigInt,
        memberAddress: userAddress,
      }),
    );

    if (isMemberResult) {
      return { hasAccess: true, userAddress, authToken };
    }

    const delegates = await web3Client.readContract(
      getDelegatesForSpace({ spaceId: spaceIdBigInt }),
    );

    const isInDelegates = delegates.some(
      (delegate) => delegate.toLowerCase() === userAddress.toLowerCase(),
    );

    if (isInDelegates) {
      const spaceDetails = await web3Client.readContract(
        getSpaceDetails({ spaceId: spaceIdBigInt }),
      );
      const [, , , , members] = spaceDetails;

      const delegators = await web3Client.readContract(
        getDelegators({
          user: userAddress,
          spaceId: spaceIdBigInt,
        }),
      );

      const membersLower = members.map((member: string) =>
        member?.toLowerCase(),
      );

      const isValidDelegate = delegators.some((delegator: `0x${string}`) =>
        membersLower.includes(delegator?.toLowerCase()),
      );

      if (isValidDelegate) {
        return { hasAccess: true, userAddress, authToken };
      }
    }

    if (accessLevel === TransparencyLevel.ORGANISATION) {
      const targetSpace = await findSpaceByWeb3Id(
        { id: Number(spaceIdBigInt) },
        { db },
      );
      if (targetSpace?.id) {
        const organisationSpaces = await findAllOrganizationSpacesForNodeById(
          { id: targetSpace.id },
          { db },
        );
        const siblingWeb3Ids = organisationSpaces
          .map((orgSpace) => orgSpace.web3SpaceId)
          .filter(
            (orgSpaceId): orgSpaceId is number =>
              typeof orgSpaceId === 'number' &&
              Number.isSafeInteger(orgSpaceId) &&
              orgSpaceId > 0 &&
              orgSpaceId !== Number(spaceIdBigInt),
          );

        if (siblingWeb3Ids.length > 0) {
          const siblingChecks = await Promise.all(
            siblingWeb3Ids.map(async (siblingId) => {
              try {
                const siblingBigInt = BigInt(siblingId);
                const siblingMember = await publicClient.readContract(
                  isMemberConfig({
                    spaceId: siblingBigInt,
                    memberAddress: userAddress,
                  }),
                );
                if (siblingMember) {
                  return true;
                }

                const siblingDelegates = await publicClient.readContract(
                  getDelegatesForSpace({ spaceId: siblingBigInt }),
                );
                const isSiblingDelegate = siblingDelegates.some(
                  (delegate) =>
                    delegate.toLowerCase() === userAddress.toLowerCase(),
                );
                if (!isSiblingDelegate) {
                  return false;
                }

                const siblingDetails = await publicClient.readContract(
                  getSpaceDetails({ spaceId: siblingBigInt }),
                );
                const [, , , , siblingMembers] = siblingDetails;
                const siblingDelegators = await publicClient.readContract(
                  getDelegators({
                    user: userAddress,
                    spaceId: siblingBigInt,
                  }),
                );
                const siblingMembersLower = siblingMembers.map(
                  (member: string) => member?.toLowerCase(),
                );
                return siblingDelegators.some((delegator: `0x${string}`) =>
                  siblingMembersLower.includes(delegator?.toLowerCase()),
                );
              } catch (error) {
                console.error(
                  `Error checking sibling org membership for space ${siblingId}:`,
                  error,
                );
                return false;
              }
            }),
          );

          if (siblingChecks.some(Boolean)) {
            return { hasAccess: true, userAddress, authToken };
          }
        }
      }

      return {
        hasAccess: false,
        response: NextResponse.json(
          {
            error: 'Access denied',
            message:
              'You need to be a member of the organisation to access this space data.',
          },
          { status: 403 },
        ),
      };
    }

    return {
      hasAccess: false,
      response: NextResponse.json(
        {
          error: 'Access denied',
          message: 'You need to be a member of this space to access its data.',
        },
        { status: 403 },
      ),
    };
  } catch (error) {
    console.error('Error checking space access:', error);
    return {
      hasAccess: false,
      response: NextResponse.json(
        {
          error: 'Failed to verify access',
          message: 'An error occurred while checking your permissions.',
        },
        { status: 500 },
      ),
    };
  }
}
