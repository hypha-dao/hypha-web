import { NextRequest, NextResponse } from 'next/server';
import {
  ENERGY_TELEMETRY_SWR_FRESH_MS,
  ENERGY_TELEMETRY_SWR_MAX_STALE_MS,
  ENERGY_TELEMETRY_SWR_TTL_SECONDS,
  MEMBER_ENERGY_HOME_TELEMETRY_PERIOD,
  energyTelemetrySwrCacheKey,
  fetchEnergyTelemetry,
  resolveHyphaApiCommunityId,
  findAllSpacesByWeb3SpaceIds,
  findBankCustomerBySpaceAndProvider,
  findEnergyCommunityBySpaceId,
  findPersonBySlug,
  getDb,
  getSpaceBankVirtualAccounts,
  resolveSpaceExecutorAddress,
  decodeEnergySourceId,
  web3Client,
  DEFAULT_BANK_PROVIDER,
} from '@hypha-platform/core/server';
import {
  buildMemberEnergyFigures,
  energyPpaV2Abi,
  getMemberSpaces,
  memberEnergyHomeIncludeTelemetry,
  membershipOnlyEnergyCommunity,
  pickActivatedBankAccount,
  type MemberEnergyHomeCommunity,
} from '@hypha-platform/core/client';
import { headers } from 'next/headers';
import { tryDecodeUriPart } from '@hypha-platform/ui-utils';
import { checkSpaceAccess } from '@web/utils/check-space-access';
import { refuseOtherPersonOnMappedHost } from '@web/lib/white-label/person-self-check';
import {
  communityForEnergyHome,
  mappedHostSpaceSlug,
  spacesForEnergyHome,
} from '@web/lib/white-label/energy-home-scope';
import {
  readStaleWhileRevalidate,
  StaleWhileRevalidateBusyError,
} from '@web/utils/stale-while-revalidate';

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
/** Return whatever communities finished before the function 504. */
const ENERGY_HOME_DEADLINE_MS = 8_000;

async function settleByDeadline<T>(
  start: () => Promise<T>,
  deadlineAt: number,
  fallback: T,
): Promise<T> {
  const left = deadlineAt - Date.now();
  if (left <= 0) return fallback;
  const work = start();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), left);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    void work.catch(() => undefined);
  }
}

type AppDb = ReturnType<typeof getDb>;
type SpaceRow = Awaited<ReturnType<typeof findAllSpacesByWeb3SpaceIds>>[number];
type EnergyMapping = NonNullable<
  Awaited<ReturnType<typeof findEnergyCommunityBySpaceId>>
>;

async function safeRead<V>(
  address: `0x${string}`,
  functionName: string,
  args?: readonly unknown[],
): Promise<V | null> {
  try {
    return (await web3Client.readContract({
      address,
      abi: energyPpaV2Abi,
      functionName,
      args,
    } as never)) as V;
  } catch (error) {
    console.warn(
      `[energy/home] ${functionName} failed`,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

function deviceIdsOf(record: unknown): number[] | null {
  if (!record || typeof record !== 'object') return null;
  const ids = (record as { deviceIds?: readonly bigint[] }).deviceIds;
  if (!ids) return null;
  return ids.map((id) => Number(id)).filter((id) => Number.isFinite(id));
}

async function loadCommunity({
  appDb,
  memberAddress,
  mapping,
  space,
  proxy,
  includeBank,
}: {
  appDb: AppDb;
  memberAddress: `0x${string}`;
  mapping: EnergyMapping;
  space: SpaceRow;
  proxy: `0x${string}`;
  includeBank: boolean;
}): Promise<MemberEnergyHomeCommunity | null> {
  if (!space.slug) return null;

  const [debt, memberRecord, sourceIds, ownerships] = await Promise.all([
    safeRead<bigint>(proxy, 'getDebtInStablecoin', [memberAddress]),
    safeRead<{ deviceIds: readonly bigint[] }>(proxy, 'getMember', [
      memberAddress,
    ]),
    safeRead<readonly `0x${string}`[]>(proxy, 'getSourceIds'),
    safeRead<readonly [readonly `0x${string}`[], readonly bigint[]]>(
      proxy,
      'getAllSourceOwnerships',
      [memberAddress],
    ),
  ]);

  const sourceIdList = sourceIds ?? [];
  const sourceRows = await Promise.all(
    sourceIdList.map(async (sourceId) => {
      const row = await safeRead<
        readonly [number, `0x${string}`, bigint, boolean]
      >(proxy, 'getSource', [sourceId]);
      if (!row) return null;
      return {
        sourceId,
        sourceLabel: decodeEnergySourceId(sourceId),
        price: row[2],
        active: row[3],
      };
    }),
  );
  const sources = sourceRows.filter(
    (row): row is NonNullable<typeof row> => row !== null,
  );
  const ownedIds = ownerships?.[0] ?? [];
  const ownedBps = ownerships?.[1] ?? [];
  const ownershipRows = ownedIds.map((sourceId, index) => ({
    sourceId,
    sourceLabel: decodeEnergySourceId(sourceId),
    ownershipBps: (ownedBps[index] ?? 0n).toString(),
  }));

  let pricePerKwhCt: bigint | null = null;
  const activeSources = sources.filter(
    (source) => source.active && source.price > 0n,
  );
  const priceById = new Map(
    activeSources.map((source) => [
      source.sourceId.toLowerCase(),
      source.price,
    ]),
  );
  let bestBps = -1;
  for (const owned of ownershipRows) {
    const price = priceById.get(owned.sourceId.toLowerCase());
    const bps = Number(owned.ownershipBps);
    if (price == null || !Number.isFinite(bps) || bps <= bestBps) continue;
    bestBps = bps;
    pricePerKwhCt = price;
  }
  if (pricePerKwhCt == null && activeSources[0]) {
    pricePerKwhCt = activeSources[0].price;
  }

  const deviceIds = deviceIdsOf(memberRecord);
  const [telemetry, treasuryAddress, bank] = await Promise.all([
    (async () => {
      if (mapping.factoryCommunityId == null) return null;
      const communityId = mapping.factoryCommunityId;
      const apiCommunityId = await resolveHyphaApiCommunityId(communityId);
      try {
        return await readStaleWhileRevalidate({
          key: energyTelemetrySwrCacheKey(
            communityId,
            MEMBER_ENERGY_HOME_TELEMETRY_PERIOD,
            memberAddress,
            deviceIds,
            apiCommunityId,
          ),
          freshMs: ENERGY_TELEMETRY_SWR_FRESH_MS,
          maxStaleMs: ENERGY_TELEMETRY_SWR_MAX_STALE_MS,
          ttlSeconds: ENERGY_TELEMETRY_SWR_TTL_SECONDS,
          load: () =>
            fetchEnergyTelemetry({
              communityId,
              period: MEMBER_ENERGY_HOME_TELEMETRY_PERIOD,
              member: memberAddress,
              deviceIds,
              apiCommunityId: apiCommunityId ?? null,
            }),
          shouldStore: (value) => value.partial !== true,
          coalesce: { waitMs: 55_000, lockSeconds: 90 },
        });
      } catch (error) {
        if (!(error instanceof StaleWhileRevalidateBusyError)) {
          console.warn(
            '[energy/home] telemetry failed',
            error instanceof Error ? error.message : error,
          );
        }
        return null;
      }
    })(),
    (async () => {
      try {
        return await resolveSpaceExecutorAddress(space);
      } catch (error) {
        console.warn(
          '[energy/home] treasury lookup failed',
          error instanceof Error ? error.message : error,
        );
        return null;
      }
    })(),
    (async () => {
      // A host response drops `bank`, so skip the lookup there.
      if (!includeBank) return null;
      try {
        const customer = await findBankCustomerBySpaceAndProvider(
          { spaceId: space.id, provider: DEFAULT_BANK_PROVIDER },
          { db: appDb },
        );
        if (!customer?.providerCustomerId || !space.slug) return null;
        const accounts = await getSpaceBankVirtualAccounts(
          space,
          { spaceSlug: space.slug, limit: 10 },
          { db: appDb },
        );
        return pickActivatedBankAccount(accounts.accounts);
      } catch (error) {
        console.warn(
          '[energy/home] bank lookup failed',
          error instanceof Error ? error.message : error,
        );
        return null;
      }
    })(),
  ]);

  const figures = buildMemberEnergyFigures({
    telemetryEnabled: telemetry?.enabled ?? false,
    consumptionKwh: telemetry?.consumptionKwh ?? [],
    consumptionByMeter: telemetry?.consumptionByMeter ?? [],
    productionBySource: telemetry?.productionBySource ?? [],
    batteryDischargeBySource: telemetry?.batteryDischargeBySource ?? [],
    memberConsumptionKwh: telemetry?.memberConsumptionKwh,
    deviceIds,
    ownerships: ownershipRows,
    sources: sources.map((source) => ({
      sourceId: source.sourceId,
      sourceLabel: source.sourceLabel,
    })),
    sourceCount: sourceIdList.length,
    provider: telemetry?.provider,
    pricePerKwhCt,
    debtMicro: debt == null ? null : debt.toString(),
  });

  return {
    spaceSlug: space.slug,
    spaceTitle: space.title ?? space.slug,
    treasuryAddress,
    bank,
    ...figures,
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ personSlug: string }> },
) {
  const { personSlug: personSlugRaw } = await params;
  const personSlug = tryDecodeUriPart(personSlugRaw);
  const headersList = await headers();
  const authToken = headersList.get('Authorization')?.split(' ')[1] || '';

  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // A request from a mapped host reads its own person only; the main app
  // (no Space header) is unchanged.
  const otherPerson = await refuseOtherPersonOnMappedHost(
    request,
    personSlug,
    authToken,
  );
  if (otherPerson) return otherPerson;
  // On a mapped host: only the host's own Space, without its bank details.
  const hostSpaceSlug = mappedHostSpaceSlug(request);
  const includeTelemetry = memberEnergyHomeIncludeTelemetry(
    request.nextUrl.searchParams,
  );

  const deadlineAt = Date.now() + ENERGY_HOME_DEADLINE_MS;

  try {
    const appDb = getDb({ authToken });
    const person = await findPersonBySlug({ slug: personSlug }, { db: appDb });
    if (!person?.address) {
      return NextResponse.json({ communities: [] });
    }

    const memberAddress = person.address as `0x${string}`;
    const memberWeb3SpaceIds = await settleByDeadline(
      () => web3Client.readContract(getMemberSpaces({ memberAddress })),
      deadlineAt,
      [] as readonly bigint[],
    );

    if (memberWeb3SpaceIds.length === 0) {
      return NextResponse.json({ communities: [] });
    }

    const web3SpaceIds = memberWeb3SpaceIds.map((id) => {
      const value = Number(id);
      if (!Number.isSafeInteger(value)) {
        throw new Error(`Invalid web3 space id: ${id.toString()}`);
      }
      return value;
    });

    const spaces = spacesForEnergyHome(
      await settleByDeadline(
        () =>
          findAllSpacesByWeb3SpaceIds(
            { web3SpaceIds, parentOnly: false },
            { db: appDb },
          ),
        deadlineAt,
        [],
      ),
      hostSpaceSlug,
    );
    const mappings = await settleByDeadline(
      () =>
        Promise.all(
          spaces.map((space) =>
            findEnergyCommunityBySpaceId(space.id, { db: appDb }),
          ),
        ),
      deadlineAt,
      spaces.map(() => null),
    );

    const communities = (
      await Promise.all(
        mappings.map(async (mapping, index) => {
          if (!mapping) return null;
          const space = spaces[index];
          if (!space?.slug) return null;
          const proxy = mapping.communityProxyAddress as `0x${string}`;
          if (!ADDRESS_RE.test(proxy)) return null;
          if (space.web3SpaceId == null) return null;
          const web3SpaceId = space.web3SpaceId;
          // The person slug is caller-chosen; only return figures for spaces
          // the requester can read. A timed-out check counts as denied.
          const access = await settleByDeadline(
            () =>
              checkSpaceAccess(request, web3SpaceId, { freshVisibility: true }),
            deadlineAt,
            null,
          );
          if (!access?.hasAccess) return null;
          if (!includeTelemetry) {
            return membershipOnlyEnergyCommunity({
              spaceSlug: space.slug,
              spaceTitle: space.title ?? space.slug,
            });
          }
          return settleByDeadline(
            () =>
              loadCommunity({
                appDb,
                memberAddress,
                mapping,
                space,
                proxy,
                includeBank: hostSpaceSlug == null,
              }),
            deadlineAt,
            null,
          );
        }),
      )
    )
      .filter((row): row is MemberEnergyHomeCommunity => row !== null)
      .map((row) => communityForEnergyHome(row, hostSpaceSlug));

    return NextResponse.json({ communities });
  } catch (error) {
    console.error('Failed to fetch member energy home:', error);
    return NextResponse.json(
      { error: 'Failed to load energy home' },
      { status: 503 },
    );
  }
}
