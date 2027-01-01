import { NextRequest, NextResponse } from 'next/server';
import {
  getTokenPrice,
  findPersonBySlug,
  connectionFor,
  getDb,
  verifyAuth,
  verifyPrivyAuthToken,
  getTokenBalancesByAddress,
  findAllTokens,
  findAllSpacesByWeb3SpaceIds,
  getTokenMeta,
  getMutualCreditInfo,
  getUsdRates,
  convertToUsd,
} from '@hypha-platform/core/server';
import {
  TOKENS,
  Token,
  validTokenTypes,
  TokenType,
  getEnergyBalances,
  getMemberSpaces,
  isVisibleWalletToken,
  buildKnownTreasuryAddressSet,
  getEnergyCommunityTokenAddresses,
  getEnergyCommunityToken,
  getEnergyCommunityTokensForSpace,
  getEnergyCommunityDisplayDecimals,
  isHyphaToken,
  HYPHA_PRICE_USD,
} from '@hypha-platform/core/client';
import { headers } from 'next/headers';
import { hasEmojiOrLink, tryDecodeUriPart } from '@hypha-platform/ui-utils';
import { ProfileRouteParams } from '@hypha-platform/epics';
import { web3Client } from '@hypha-platform/core/server';
import { erc20Abi } from 'viem';
import { refuseOtherPersonOnMappedHost } from '@web/lib/white-label/person-self-check';

type HoldingRead = {
  /** Null when balanceOf failed. The row stays at zero, matching the old per-token catch. */
  amount: bigint | null;
  decimals: number;
  totalSupply: bigint | null;
};

function unitsFromRaw(raw: bigint, decimals: number): number {
  const scale = 10n ** BigInt(decimals);
  return Number(raw / scale) + Number(raw % scale) / 10 ** decimals;
}

/** One multicall wave for balance, decimals, and supply instead of a round trip per token. */
async function readHoldings(
  tokens: { address: `0x${string}` }[],
  owner: `0x${string}`,
): Promise<Map<string, HoldingRead>> {
  const out = new Map<string, HoldingRead>();
  const chunkSize = 40;
  for (let start = 0; start < tokens.length; start += chunkSize) {
    const slice = tokens.slice(start, start + chunkSize);
    const contracts = slice.flatMap((token) => {
      const base = { address: token.address, abi: erc20Abi } as const;
      return [
        {
          ...base,
          functionName: 'balanceOf' as const,
          args: [owner] as const,
        },
        { ...base, functionName: 'decimals' as const },
        { ...base, functionName: 'totalSupply' as const },
      ];
    });
    const results = await web3Client.multicall({
      allowFailure: true,
      blockTag: 'safe',
      contracts,
    });
    slice.forEach((token, index) => {
      const balance = results[index * 3];
      const decimals = results[index * 3 + 1];
      const supply = results[index * 3 + 2];
      out.set(token.address.toLowerCase(), {
        amount:
          balance?.status === 'success' ? (balance.result as bigint) : null,
        decimals: decimals?.status === 'success' ? Number(decimals.result) : 18,
        totalSupply:
          supply?.status === 'success' ? (supply.result as bigint) : null,
      });
    });
  }
  return out;
}

type SourceResult<T> = { ok: true; value: T } | { ok: false; value: T };

/**
 * Transient Alchemy / RPC blips used to return an empty fallback on the first
 * failure, which the client then treated as the real wallet (balance flicker).
 * One short retry absorbs most of those; the caller still learns whether the
 * source actually succeeded so incomplete responses can be marked.
 */
async function withRetry<T>(
  label: string,
  fn: () => Promise<T>,
  fallback: T,
  attempts = 2,
): Promise<SourceResult<T>> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return { ok: true, value: await fn() };
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
      }
    }
  }
  console.warn(`Failed to ${label} after ${attempts} attempts:`, lastError);
  return { ok: false, value: fallback };
}

/**
 * True when the token is a signed-in person's. Privy verifies it (signature,
 * issuer, audience, expiry). Where Privy cannot confirm it, the authenticated
 * database connection is asked, which is the check this route relied on
 * before: it answers a user id only for a token it accepts. Anything that
 * throws is a refusal.
 */
async function isSignedInCaller(authToken: string): Promise<boolean> {
  try {
    const verified = await verifyPrivyAuthToken(authToken);
    if (verified.ok) return true;
    return await verifyAuth({ db: getDb({ authToken }) });
  } catch (error) {
    console.warn(
      'Wallet caller verification failed:',
      error instanceof Error ? error.message : 'unknown',
    );
    return false;
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<ProfileRouteParams> },
) {
  const { personSlug: personSlugRaw } = await params;
  const personSlug = tryDecodeUriPart(personSlugRaw);
  const headersList = await headers();
  const authToken = headersList.get('Authorization')?.split(' ')[1] || '';
  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  // The person below is read on the app's own connection, which checks no
  // token. So the token is verified here, before anything is looked up.
  if (!(await isSignedInCaller(authToken))) {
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

  try {
    // Read where profiles are written and where `/me` and Home read the
    // person this slug came from: the app's own database. Where the
    // authenticated connection does not see that row (on a preview it is
    // another database, which a person who signed up on that preview is not
    // in), their own wallet answered "Person not found".
    const person = await findPersonBySlug(
      { slug: personSlug },
      {
        db: connectionFor({
          actor: { kind: 'service', name: 'person-wallet' },
        }),
      },
    );
    if (!person) {
      return NextResponse.json({ error: 'Person not found' }, { status: 404 });
    }

    const address = person.address as `0x${string}`;
    if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
      return NextResponse.json(
        { error: 'Invalid or missing address' },
        { status: 400 },
      );
    }

    /**
     * Run independent top-level fetches in parallel: on-chain energy balance, on-chain
     * member-spaces, off-chain external token balances, and the in-DB tokens list. They
     * share no data dependencies and previously ran sequentially, dominating TTFB.
     * Alchemy balances are only used to surface held DB-registered / catalogue tokens —
     * unknown ERC-20 spam is dropped via isVisibleWalletToken.
     */
    const [
      energySource,
      memberSpacesSource,
      externalTokensSource,
      rawDbTokensForSeed,
    ] = await Promise.all([
      withRetry(
        'fetch energy balance',
        () => web3Client.readContract(getEnergyBalances({ member: address })),
        null,
      ),
      withRetry(
        'fetch member spaces',
        () =>
          web3Client.readContract(getMemberSpaces({ memberAddress: address })),
        null,
      ),
      withRetry(
        'fetch external token balances',
        () => getTokenBalancesByAddress(address),
        [] as Awaited<ReturnType<typeof getTokenBalancesByAddress>>,
      ),
      findAllTokens({ db: getDb({ authToken }) }, { search: undefined }),
    ]);

    const energyResult = energySource.value;
    const memberSpacesResult = memberSpacesSource.value;
    const externalTokens = externalTokensSource.value;

    // Alchemy is what discovers holdings outside the energy/member catalogues.
    // When it fails we still assemble a partial wallet (HYPHA/USDC + energy
    // community tokens), but the client must not treat that as the full set.
    const incompleteSources: string[] = [];
    if (!externalTokensSource.ok) incompleteSources.push('alchemy');
    if (!memberSpacesSource.ok) incompleteSources.push('memberSpaces');
    if (!energySource.ok) incompleteSources.push('energy');

    const energyBalanceRaw: bigint = energyResult
      ? BigInt(energyResult[0])
      : 0n;
    const energyTokenAddress: `0x${string}` | undefined = energyResult
      ? (energyResult[1] as `0x${string}`)
      : undefined;

    /**
     * Spaces the user is a member of (web3 ids). Used below to surface tokens the user
     * can spend on credit even when their on-chain balance is zero.
     */
    const memberWeb3SpaceIds: Set<number> = memberSpacesResult
      ? new Set(
          (memberSpacesResult as readonly bigint[]).map((id) => Number(id)),
        )
      : new Set();

    /** DB + energy-community addresses — Alchemy-held registered tokens pass. */
    const dbKnownAddresses = buildKnownTreasuryAddressSet(
      rawDbTokensForSeed,
      getEnergyCommunityTokenAddresses(),
    );

    const parsedExternalTokens: Token[] = externalTokens
      .filter((token) =>
        isVisibleWalletToken(token?.tokenAddress, dbKnownAddresses),
      )
      .map((token) => ({
        symbol: token.symbol || 'UNKNOWN',
        name: token.name || 'Unnamed',
        address: token.tokenAddress as `0x${string}`,
        icon: token.logo || '/placeholder/token-icon.svg',
        type: 'utility' as const,
      }));

    const filteredExternalTokens = parsedExternalTokens.filter((token) => {
      return !hasEmojiOrLink(token.symbol) && !hasEmojiOrLink(token.name);
    });

    const addressMap = new Map<string, Token>();
    TOKENS.forEach((token) =>
      addressMap.set(token.address.toLowerCase(), token),
    );

    if (energyTokenAddress) {
      const lower = energyTokenAddress.toLowerCase();
      if (!addressMap.has(lower)) {
        let name = 'Unnamed';
        let symbol = 'UNKNOWN';
        try {
          const erc20NameAbi = [
            {
              type: 'function',
              inputs: [],
              name: 'name',
              outputs: [{ internalType: 'string', type: 'string' }],
              stateMutability: 'view',
            },
          ] as const;
          const erc20SymbolAbi = [
            {
              type: 'function',
              inputs: [],
              name: 'symbol',
              outputs: [{ internalType: 'string', type: 'string' }],
              stateMutability: 'view',
            },
          ] as const;
          [name, symbol] = await Promise.all([
            web3Client.readContract({
              address: energyTokenAddress,
              abi: erc20NameAbi,
              functionName: 'name',
            }),
            web3Client.readContract({
              address: energyTokenAddress,
              abi: erc20SymbolAbi,
              functionName: 'symbol',
            }),
          ]);
        } catch (error) {
          console.warn('Failed to fetch energy token metadata:', error);
        }
        const token: Token = {
          name,
          symbol,
          address: energyTokenAddress,
          icon: '/placeholder/token-icon.svg',
          type: 'utility' as const,
        };
        addressMap.set(lower, token);
      }
    }

    /**
     * Also include dbTokens issued by spaces the user is a member of — this lets us
     * surface credit-enabled tokens even when the user has 0 balance (so they appear
     * in transfer dropdowns when eligible by space membership). We restrict to member
     * spaces because credit eligibility is gated on space membership; iterating every
     * token in the DB is needlessly expensive for the user-profile endpoint.
     * Non-credit tokens with 0 balance are filtered out below.
     */
    let memberDbSpaceIds: Set<number> = new Set();
    let memberSpaceSlugs: string[] = [];
    if (memberWeb3SpaceIds.size > 0) {
      try {
        const memberSpaces = await findAllSpacesByWeb3SpaceIds(
          {
            web3SpaceIds: Array.from(memberWeb3SpaceIds),
            parentOnly: false,
          },
          { db: getDb({ authToken }) },
        );
        memberDbSpaceIds = new Set(memberSpaces.map((s) => s.id));
        memberSpaceSlugs = memberSpaces.map((s) => s.slug);
      } catch (error) {
        console.warn('Failed to resolve member space db ids:', error);
      }
    }

    /** Track which addresses come from dbTokens — others (HYPHA/USDC/external) skip the mutual credit RPC. */
    const dbTokenAddresses = new Set<string>();
    rawDbTokensForSeed.forEach((t) => {
      if (!t.address) return;
      const lower = t.address.toLowerCase();
      dbTokenAddresses.add(lower);
      if (addressMap.has(lower)) return;
      if (t.spaceId == null || !memberDbSpaceIds.has(t.spaceId)) return;
      addressMap.set(lower, {
        symbol: t.symbol ?? 'UNKNOWN',
        name: t.name ?? 'Unnamed',
        address: t.address as `0x${string}`,
        icon: t.iconUrl ?? '/placeholder/token-icon.svg',
        type: validTokenTypes.includes(t.type as TokenType)
          ? (t.type as TokenType)
          : 'utility',
      });
    });

    // Alchemy-held tokens that are DB-registered or catalogue (already filtered
    // above) — covers holdings from spaces the user is not a member of.
    // Prefer energy-community catalogue metadata (icons/names) when present.
    filteredExternalTokens.forEach((token) => {
      const lower = token.address.toLowerCase();
      if (!addressMap.has(lower)) {
        addressMap.set(lower, getEnergyCommunityToken(lower) ?? token);
      }
    });

    // Direct balance reads for EnergyPPAv2 tokens of spaces the user belongs to
    // (Alchemy often lags on freshly deployed community tokens).
    for (const slug of memberSpaceSlugs) {
      for (const token of getEnergyCommunityTokensForSpace(slug)) {
        const lower = token.address.toLowerCase();
        if (!addressMap.has(lower)) addressMap.set(lower, token);
      }
    }

    // Final gate: even if a path other than Alchemy merge injects an address,
    // unknown airdrop / spam tokens never reach the wallet token list.
    const knownForDisplay = buildKnownTreasuryAddressSet(
      [],
      [...dbKnownAddresses, energyTokenAddress],
    );
    const allTokens: Token[] = Array.from(addressMap.values()).filter((token) =>
      isVisibleWalletToken(token.address, knownForDisplay),
    );

    // Rates are needed to sum tokens priced in different currencies into one
    // total, and do not depend on the prices, so pay for one round-trip.
    const [prices, usdRates] = await Promise.all([
      getTokenPrice(allTokens.map(({ address }) => address)).catch(
        (error: unknown) => {
          console.error('Failed to fetch token prices:', error);
          return {} as Record<string, number | undefined>;
        },
      ),
      getUsdRates(),
    ]);

    const rawDbTokens = rawDbTokensForSeed;
    const dbTokens = rawDbTokens.map((token) => ({
      agreementId: token.agreementId ?? undefined,
      spaceId: token.spaceId ?? undefined,
      name: token.name,
      symbol: token.symbol,
      maxSupply: token.maxSupply,
      type: validTokenTypes.includes(token.type as TokenType)
        ? (token.type as TokenType)
        : 'utility',
      iconUrl: token.iconUrl ?? undefined,
      transferable: token.transferable,
      isVotingToken: token.isVotingToken,
      address: token.address ?? undefined,
    }));

    const referencePriceByAddress: Record<string, number> = {};
    const referenceCurrencyByAddress: Record<string, string> = {};
    const capitalByAddress: Record<string, string> = {};
    rawDbTokens.forEach((t) => {
      if (t.address && t.referencePrice != null) {
        const parsed = Number(t.referencePrice);
        if (Number.isFinite(parsed) && parsed >= 0) {
          referencePriceByAddress[t.address.toLowerCase()] = parsed;
        }
      }
      if (t.address && t.referenceCurrency) {
        referenceCurrencyByAddress[t.address.toLowerCase()] =
          t.referenceCurrency;
      }
      if (t.address && t.capital) {
        capitalByAddress[t.address.toLowerCase()] = t.capital;
      }
    });

    const holdings = await readHoldings(allTokens, address);

    const assets = await Promise.all(
      allTokens.map(async (token) => {
        try {
          const isEnergyToken =
            token.address.toLowerCase() === energyTokenAddress?.toLowerCase();
          const holding = holdings.get(token.address.toLowerCase());
          /**
           * Mutual credit only exists on RegularSpaceToken instances issued through the
           * platform. Skipping the multicall for the energy token and for tokens that
           * are not in the DB (e.g. HYPHA, USDC, external balances) avoids a wasted RPC
           * round-trip per token, which dominated the previous endpoint latency.
           */
          const shouldFetchCredit =
            !isEnergyToken && dbTokenAddresses.has(token.address.toLowerCase());

          const [meta, mutualCredit] = await Promise.all([
            getTokenMeta(token.address, dbTokens),
            shouldFetchCredit
              ? getMutualCreditInfo(token.address, address)
              : Promise.resolve(null),
          ]);

          const chainDecimals = holding?.decimals ?? 18;
          const displayDecimals = getEnergyCommunityDisplayDecimals(
            token.address,
            chainDecimals,
          );
          let amount: number;
          if (isEnergyToken) {
            amount = unitsFromRaw(energyBalanceRaw, chainDecimals);
          } else {
            amount =
              holding?.amount == null
                ? 0
                : unitsFromRaw(holding.amount, displayDecimals);
          }
          const totalSupply = holding?.totalSupply ?? null;
          let rate = isEnergyToken ? 1 : prices[token.address] || 0;
          /**
           * Currency `rate` is denominated in. Market feeds and the fixed HYPHA
           * rate are USD; only a DB reference price carries its own currency.
           */
          let rateCurrency = 'USD';
          // HYPHA sells at a contract-fixed rate, so it overrides any feed price.
          if (isHyphaToken(token.address)) {
            rate = HYPHA_PRICE_USD;
          }
          if (rate === 0) {
            rate = referencePriceByAddress[token.address.toLowerCase()] ?? 0;
            if (rate > 0) {
              rateCurrency =
                referenceCurrencyByAddress[token.address.toLowerCase()] ??
                'USD';
            }
          }
          // 1 display NRG ≈ 1 EURC/USDC after credit decimal normalization.
          if (
            rate === 0 &&
            getEnergyCommunityToken(token.address)?.type === 'credits'
          ) {
            rate = 1;
          }
          return {
            ...meta,
            address: token.address,
            value: amount,
            tokenPrice: rate,
            referenceCurrency: rateCurrency,
            capital: capitalByAddress[token.address.toLowerCase()] ?? null,
            usdEqual: convertToUsd(rate * amount, rateCurrency, usdRates),
            chartData: [],
            transactions: [],
            closeUrl: [],
            slug: '',
            supply: totalSupply
              ? {
                  total: unitsFromRaw(totalSupply, displayDecimals),
                }
              : undefined,
            space: meta.space
              ? {
                  slug: meta.space.slug,
                  title: meta.space.title,
                }
              : undefined,
            mutualCredit:
              mutualCredit && mutualCredit.isCreditEnabled
                ? {
                    defaultCreditLimit: mutualCredit.defaultCreditLimit,
                    creditBalance: mutualCredit.creditBalance,
                    netBalance: mutualCredit.netBalance,
                    whitelistedSpaceIds: mutualCredit.whitelistedSpaceIds,
                    creditLimit: mutualCredit.creditLimit,
                    creditLimitLeft: mutualCredit.creditLimitLeft,
                    /**
                     * The user is credit-eligible if any space they are a member of is
                     * in the token's credit whitelist. We rely on the on-chain whitelist
                     * because the contract authorizes credit by space membership.
                     */
                    creditEligible: mutualCredit.whitelistedSpaceIds.some(
                      (id) => memberWeb3SpaceIds.has(id),
                    ),
                  }
                : undefined,
          };
        } catch (err) {
          console.warn(`Skipping token ${token.address}: ${err}`);
          return null;
        }
      }),
    );

    const validAssets = assets.filter((a) => a !== null) as NonNullable<
      (typeof assets)[0]
    >[];

    /**
     * Keep tokens with non-zero balance, predefined `TOKENS` (e.g. HYPHA, USDC), the
     * energy token, and credit-eligible tokens (so users see and can spend on credit
     * even at 0 balance). Drop the noise of every zero-balance space token in the DB.
     */
    const knownAddresses = new Set<string>([
      ...TOKENS.map((t) => t.address.toLowerCase()),
      ...(energyTokenAddress ? [energyTokenAddress.toLowerCase()] : []),
    ]);
    const visibleAssets = validAssets.filter((a) => {
      if (a.value > 0) return true;
      if (knownAddresses.has(a.address.toLowerCase())) return true;
      const mc = (a as { mutualCredit?: { creditEligible?: boolean } })
        .mutualCredit;
      return Boolean(mc?.creditEligible);
    });

    const sorted = visibleAssets.sort((a, b) =>
      a.usdEqual === b.usdEqual ? b.value - a.value : b.usdEqual - a.usdEqual,
    );

    return NextResponse.json({
      assets: sorted,
      balance: sorted.reduce((sum, asset) => sum + asset.usdEqual, 0),
      // Empty when every upstream source answered. Non-empty means this payload
      // is missing a slice of holdings (most often Alchemy → "energy-only" look).
      incompleteSources,
    });
  } catch (error) {
    console.error('Failed to fetch user assets:', error);
    return NextResponse.json(
      { error: 'Failed to fetch user assets.' },
      { status: 500 },
    );
  }
}
