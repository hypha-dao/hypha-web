import { NextRequest, NextResponse } from 'next/server';
import {
  findSpaceShellBySlug,
  getTokenMeta,
  getTokenBalancesByAddress,
  web3Client,
  findAllTokens,
  selectKnownHeldTokens,
  getEnergyCommunityTokensForSpace,
  getEnergyCommunityToken,
  getEnergyCommunityTokenAddresses,
  parseHttpPaginationParams,
  buildPaginatedResponse,
} from '@hypha-platform/core/server';
import {
  getSpaceRegularTokens,
  getSpaceDecayingTokens,
  getSpaceOwnershipTokens,
  Token,
  TOKENS,
  ALLOWED_SPACES,
  isVisibleWalletToken,
  buildKnownTreasuryAddressSet,
} from '@hypha-platform/core/client';
import { db } from '@hypha-platform/storage-postgres';
import { hasEmojiOrLink } from '@hypha-platform/ui-utils';
import { checkSpaceAccess } from '@web/utils/check-space-access';

/**
 * Catalogue of tokens a space can pick in proposal forms (issued + held).
 * Paginated via `page` / `pageSize`; pickers request a large page so the
 * dropdown stays complete.
 */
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

    if (space.web3SpaceId) {
      const { hasAccess, response } = await checkSpaceAccess(
        request,
        space.web3SpaceId as number,
      );

      if (!hasAccess && response) {
        return response;
      }
    }

    const spaceAddress = space.address as `0x${string}`;
    if (!spaceAddress || !/^0x[a-fA-F0-9]{40}$/.test(spaceAddress)) {
      return NextResponse.json(
        { error: 'Invalid or missing space address' },
        { status: 400 },
      );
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
    }));

    let regularTokens: readonly `0x${string}`[] = [];
    let ownershipTokens: readonly `0x${string}`[] = [];
    let decayingTokens: readonly `0x${string}`[] = [];
    try {
      const [regularResult, ownershipResult, decayingResult] =
        await web3Client.multicall({
          contracts: [
            getSpaceRegularTokens({ spaceId }),
            getSpaceOwnershipTokens({ spaceId }),
            getSpaceDecayingTokens({ spaceId }),
          ],
        });
      regularTokens =
        regularResult.status === 'success' && regularResult.result.length !== 0
          ? regularResult.result
          : [];
      ownershipTokens =
        ownershipResult.status === 'success' &&
        ownershipResult.result.length !== 0
          ? ownershipResult.result
          : [];
      decayingTokens =
        decayingResult.status === 'success' &&
        decayingResult.result.length !== 0
          ? decayingResult.result
          : [];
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
      return NextResponse.json(
        { error: 'Failed to fetch contract data.' },
        { status: 500 },
      );
    }

    const addressMap = new Map<string, Token>();
    const filteredTokens = TOKENS.filter((token) => {
      return token.symbol === 'HYPHA'
        ? ALLOWED_SPACES.includes(spaceAddress)
        : true;
    });
    filteredTokens.forEach((token) =>
      addressMap.set(token.address.toLowerCase(), token),
    );

    regularTokens.forEach((address) => {
      if (!addressMap.has(address.toLowerCase())) {
        addressMap.set(address.toLowerCase(), {
          symbol: '',
          name: '',
          address,
          icon: '/placeholder/token-icon.svg',
          type: 'utility',
        });
      } else {
        addressMap.set(address.toLowerCase(), {
          ...addressMap.get(address.toLowerCase())!,
          type: 'utility',
        });
      }
    });

    ownershipTokens.forEach((address) => {
      if (!addressMap.has(address.toLowerCase())) {
        addressMap.set(address.toLowerCase(), {
          symbol: '',
          name: '',
          address,
          icon: '/placeholder/token-icon.svg',
          type: 'ownership',
        });
      } else {
        addressMap.set(address.toLowerCase(), {
          ...addressMap.get(address.toLowerCase())!,
          type: 'ownership',
        });
      }
    });

    decayingTokens.forEach((address) => {
      if (!addressMap.has(address.toLowerCase())) {
        addressMap.set(address.toLowerCase(), {
          symbol: '',
          name: '',
          address,
          icon: '/placeholder/token-icon.svg',
          type: 'voice',
        });
      } else {
        addressMap.set(address.toLowerCase(), {
          ...addressMap.get(address.toLowerCase())!,
          type: 'voice',
        });
      }
    });

    getEnergyCommunityTokensForSpace(space.slug).forEach((token) => {
      addressMap.set(token.address.toLowerCase(), token);
    });

    // Include tokens this treasury holds that were issued by other spaces so
    // proposal pickers (Deploy Funds, Pay for Expenses, …) match the treasury
    // list. Alchemy discovers ERC-20s; keep only DB / catalogue /
    // energy-community addresses so spam stays out.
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
      [
        ...dbKnownAddresses,
        ...regularTokens,
        ...ownershipTokens,
        ...decayingTokens,
      ],
    );
    const allTokens: Token[] = Array.from(addressMap.values()).filter((token) =>
      isVisibleWalletToken(token.address, knownForDisplay),
    );

    const resolvedAssets = await Promise.all(
      allTokens.map(async (token) => {
        try {
          const meta = await getTokenMeta(token.address, dbTokens);
          if (hasEmojiOrLink(meta.name) || hasEmojiOrLink(meta.symbol)) {
            return null;
          }
          return {
            ...meta,
            address: token.address,
          };
        } catch (err) {
          console.warn(`Skipping token ${token.address}: ${err}`);
          return null;
        }
      }),
    );

    const validAssets = resolvedAssets.filter((a) => a !== null) as NonNullable<
      (typeof resolvedAssets)[0]
    >[];

    const { page, pageSize, offset } = parseHttpPaginationParams(
      new URL(request.url),
      { defaultPageSize: 500, maxPageSize: 500 },
    );
    const pageAssets = validAssets.slice(offset, offset + pageSize);

    const payload = buildPaginatedResponse(
      pageAssets,
      validAssets.length,
      page,
      pageSize,
    );
    return NextResponse.json({
      ...payload,
      assets: payload.data,
    });
  } catch (error) {
    console.error('Failed to fetch assets:', error);
    return NextResponse.json(
      { error: 'Failed to fetch assets.' },
      { status: 500 },
    );
  }
}
