import { NextRequest, NextResponse } from 'next/server';
import {
  web3Client,
  findSpaceShellBySlug,
  getTokenPrice,
  getTokenBalancesByAddress,
  getBalance,
  getTokenMeta,
  findAllTokens,
  getSupply,
  getUsdRates,
  convertToUsd,
} from '@hypha-platform/core/server';
import {
  getSpaceDetails,
  getSpaceRegularTokens,
  getSpaceDecayingTokens,
  getSpaceOwnershipTokens,
  TOKENS,
  Token,
  ALLOWED_SPACES,
  getTokenDecimals,
  isVisibleWalletToken,
  buildKnownTreasuryAddressSet,
  selectKnownHeldTokens,
  getEnergyCommunityTokensForSpace,
  getAllEnergyCommunityTokens,
  getEnergyCommunityToken,
  getEnergyCommunityTokenAddresses,
  getEnergyCommunityDisplayDecimals,
  isHyphaToken,
  HYPHA_PRICE_USD,
} from '@hypha-platform/core/client';
import { db } from '@hypha-platform/storage-postgres';
import { canConvertToBigInt, hasEmojiOrLink } from '@hypha-platform/ui-utils';
import { checkSpaceAccess } from '@web/utils/check-space-access';

const EVC_TOKEN_ADDRESS = '0xEa6FC1ff9C204E7b40073cCB091Ca8ac30B0B80a';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ spaceSlug: string }> },
) {
  const { spaceSlug } = await params;
  const bestEffort = request.nextUrl.searchParams.get('bestEffort') === 'true';

  try {
    const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
    if (!space || !canConvertToBigInt(space.web3SpaceId)) {
      return NextResponse.json({ error: 'Space not found' }, { status: 404 });
    }

    const { hasAccess, response } = await checkSpaceAccess(
      request,
      space.web3SpaceId as number,
    );

    if (!hasAccess && response) {
      return response;
    }

    const spaceId = BigInt(space.web3SpaceId as number);

    const rawDbTokens = await findAllTokens({ db }, { search: undefined });
    const dbTokens = rawDbTokens.map((token) => ({
      agreementId: token.agreementId ?? undefined,
      spaceId: token.spaceId ?? undefined,
      name: token.name,
      symbol: token.symbol,
      maxSupply: token.maxSupply,
      type: token.type as
        | 'utility'
        | 'credits'
        | 'ownership'
        | 'voice'
        | 'impact'
        | 'community_currency',
      iconUrl: token.iconUrl ?? undefined,
      transferable: token.transferable,
      isVotingToken: token.isVotingToken,
      address: token.address ?? undefined,
      createdAt: token.createdAt ?? undefined,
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

    let spaceDetails;
    let spaceTokens;
    try {
      spaceDetails = await web3Client.readContract(
        getSpaceDetails({ spaceId }),
      );

      spaceTokens = await web3Client.multicall({
        contracts: [
          getSpaceRegularTokens({ spaceId }),
          getSpaceOwnershipTokens({ spaceId }),
          getSpaceDecayingTokens({ spaceId }),
        ],
      });
    } catch (err: any) {
      const errorMessage =
        err?.message || err?.shortMessage || JSON.stringify(err);
      if (errorMessage.includes('rate limit') || errorMessage.includes('429')) {
        console.warn(
          'Rate limit exceeded when calling readContract:',
          errorMessage,
        );
        return NextResponse.json(
          {
            error: 'External API rate limit exceeded. Please try again later.',
          },
          { status: 503 },
        );
      }

      console.error('Error while calling readContract:', err);
      if (bestEffort) {
        return NextResponse.json({
          assets: [],
          balance: 0,
        });
      }
      return NextResponse.json(
        { error: 'Failed to fetch contract data.' },
        { status: 500 },
      );
    }

    const spaceAddress = spaceDetails[9] as `0x${string}`;
    if (!spaceAddress || !/^0x[a-fA-F0-9]{40}$/.test(spaceAddress)) {
      if (bestEffort) {
        return NextResponse.json({
          assets: [],
          balance: 0,
        });
      }
      return NextResponse.json(
        { error: 'Invalid or missing executor address' },
        { status: 400 },
      );
    }

    spaceTokens = spaceTokens
      .filter(
        (response) =>
          response.status === 'success' && response.result.length !== 0,
      )
      .map(({ result }) => result)
      .flat() as `0x${string}`[];

    const addressMap = new Map<string, Token>();
    /** Tokens issued by this space — always listed in its treasury, even at 0 balance. */
    const issuedBySpaceAddresses = new Set<string>();

    const filteredTokens = TOKENS.filter((token) =>
      token.symbol === 'HYPHA' ? ALLOWED_SPACES.includes(spaceAddress) : true,
    );

    filteredTokens.forEach((token) =>
      addressMap.set(token.address.toLowerCase(), token),
    );

    spaceTokens.forEach((address) => {
      const lower = address.toLowerCase();
      issuedBySpaceAddresses.add(lower);
      if (!addressMap.has(lower)) {
        addressMap.set(lower, {
          symbol: '',
          name: '',
          address,
          icon: '/placeholder/token-icon.svg',
          type: 'utility' as const,
        });
      }
    });

    // DB-registered tokens for this space (covers newly issued tokens before
    // on-chain space-token lists / external balance indexers catch up).
    rawDbTokens.forEach((token) => {
      if (token.spaceId !== space.id || !token.address) return;
      const lower = token.address.toLowerCase();
      if (!/^0x[a-fA-F0-9]{40}$/.test(token.address)) return;
      issuedBySpaceAddresses.add(lower);
      if (!addressMap.has(lower)) {
        addressMap.set(lower, {
          symbol: token.symbol || '',
          name: token.name || '',
          address: token.address as `0x${string}`,
          icon: token.iconUrl || '/placeholder/token-icon.svg',
          type: (token.type as Token['type']) || 'utility',
        });
      }
    });

    // EnergyPPAv2 community tokens (energy credit + source ownership) are
    // deployed outside the space token factories — register them explicitly
    // on the issuer space, and also probe balances on every space so member
    // treasuries (e.g. Escola) surface held ownership / credit tokens.
    getEnergyCommunityTokensForSpace(space.slug).forEach((token) => {
      const lower = token.address.toLowerCase();
      issuedBySpaceAddresses.add(lower);
      addressMap.set(lower, token);
    });
    getAllEnergyCommunityTokens().forEach((token) => {
      const lower = token.address.toLowerCase();
      if (!addressMap.has(lower)) {
        addressMap.set(lower, token);
      }
    });

    // Discover tokens this treasury holds that were issued by other spaces.
    // Alchemy lists ERC-20s at the executor; keep only DB / catalogue /
    // energy-community addresses so spam stays out (same filter as person
    // wallets). Do not mark these issuedBySpace — the UI already shows
    // non-issued tokens when their balance is > 0.
    const dbKnownAddresses = buildKnownTreasuryAddressSet(
      rawDbTokens,
      getEnergyCommunityTokenAddresses(),
    );

    try {
      const held = await getTokenBalancesByAddress(spaceAddress);
      for (const token of selectKnownHeldTokens(held, dbKnownAddresses)) {
        const lower = token.address.toLowerCase();
        if (addressMap.has(lower)) continue;
        addressMap.set(lower, getEnergyCommunityToken(lower) ?? token);
      }
    } catch (error: unknown) {
      console.warn('Failed to fetch held token balances:', error);
    }

    const knownForDisplay = buildKnownTreasuryAddressSet(
      [],
      [...dbKnownAddresses, ...issuedBySpaceAddresses],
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

    const assets = await Promise.all(
      allTokens.map(async (token) => {
        try {
          const meta = await getTokenMeta(token.address, dbTokens);
          if (hasEmojiOrLink(meta.name) || hasEmojiOrLink(meta.symbol)) {
            return null;
          }
          const { amount } = await getBalance(token.address, spaceAddress);
          let totalSupply: bigint | undefined;
          try {
            const supply = await getSupply(token.address);
            totalSupply = supply.totalSupply;
          } catch (err) {
            console.warn(
              `Failed to fetch supply for token ${token.address}: ${err}`,
            );
          }
          let rate = prices[token.address] || 0;
          /**
           * Currency `rate` is denominated in. Market feeds and the fixed HYPHA
           * rate are USD; only a DB reference price carries its own currency.
           */
          let rateCurrency = 'USD';
          if (token.address.toLowerCase() === EVC_TOKEN_ADDRESS) {
            rate = 1;
          }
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
          const contractDecimals = await getTokenDecimals(token.address);
          const displayDecimals = getEnergyCommunityDisplayDecimals(
            token.address,
            contractDecimals,
          );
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
            issuedBySpace: issuedBySpaceAddresses.has(
              token.address.toLowerCase(),
            ),
            supply: totalSupply
              ? {
                  total: Number(totalSupply / 10n ** BigInt(displayDecimals)),
                }
              : undefined,
            space: meta.space
              ? {
                  slug: meta.space.slug,
                  title: meta.space.title,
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

    const sorted = validAssets.sort((a, b) =>
      a.usdEqual === b.usdEqual ? b.value - a.value : b.usdEqual - a.usdEqual,
    );

    return NextResponse.json({
      assets: sorted,
      balance: sorted.reduce((sum, asset) => sum + asset.usdEqual, 0),
    });
  } catch (error) {
    console.error('Failed to fetch assets:', error);
    if (bestEffort) {
      return NextResponse.json({
        assets: [],
        balance: 0,
      });
    }
    return NextResponse.json(
      { error: 'Failed to fetch assets.' },
      { status: 500 },
    );
  }
}
