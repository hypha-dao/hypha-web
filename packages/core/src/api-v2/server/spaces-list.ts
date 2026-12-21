import 'server-only';

import {
  findSharingChannels,
  type ChannelLabel,
  type SharingChannel,
} from '../../access/shared-sources';
import { errorCodes } from '../../common/error-codes';
import { withinTime } from '../../common/within-time';
import { readChainClock } from '../../access/chain-reads';
import type { ReadCtx } from '../../data-access/types';
import {
  SOURCE_TIMEOUT_MS,
  listSharedSpaces,
  type ListedSharedSpace,
} from '../../features/list-shared-spaces';
import { listSpaces, type ListedSpace } from '../../features/list-spaces';
import { SPACES_LIST_INCLUDE_BLOCKS, parseInclude } from '../include';
import { toV2Failure, type V2Caller, type V2Failure } from '../failure';
import {
  badInclude,
  badInput,
  badLimits,
  pageOf,
  type V2BadRequest,
} from './request';
import {
  decodeSpacesCursor,
  encodeSpacesCursor,
  filtersKey,
  type SpacesCursor,
} from './spaces-cursor';

export type SpacesListQuery = {
  web3SpaceIds?: number[];
  slugs?: string[];
  /** Top-level spaces only; `true` when not sent. */
  parentOnly?: boolean;
  omitArchived?: boolean;
  omitSandbox?: boolean;
  /** Only the spaces the person chose for this app; it narrows, never widens. */
  chosen?: boolean;
  /** `all` = also the spaces that other channels share with the app's. Nothing else is accepted. */
  channels?: string;
  /** `nextCursor` of the previous page, sent with the same filters. */
  cursor?: string;
  pageSize?: number;
  /** Not a parameter of this list: refused, so an app never reads the first page forever. */
  page?: number;
  include?: string | null;
};

/** `channel` is there only with `channels=all`: the channel the space comes from. */
export type SpacesListItem = (ListedSpace | ListedSharedSpace) & {
  channel?: ChannelLabel;
};

export type SpacesListV2 = {
  /**
   * The features' spaces plus the requested blocks: `SpaceFacts` for the app's own channel, the
   * shorter `SharedSpaceFacts` for another one's. Never a person's wallet address (`memberCount`
   * and `memberships/me` instead), member rows, documents or the chat room.
   */
  data: SpacesListItem[];
  /** Only `nextCursor: null` is the end: a page before it can have fewer items, or none. */
  pagination: { pageSize: number; nextCursor: string | null };
  /**
   * Only with `channels=all`: the sharing channels this page should have read and could not. Their
   * spaces are missing here, and the next page goes on after them.
   */
  unavailableChannels?: ChannelLabel[];
  asOf: string;
  asOfBlock: number | null;
};

/**
 * How many sharing channels one page reads. The next page goes on with the others, so none is left
 * out; an instance keeps few channel databases open, and one list must not take them all.
 */
export const SHARING_CHANNELS_PER_PAGE = 4;

/**
 * API presentation of the space list: the viewer-aware list, page by page. The app's own channel
 * comes first; with `channels=all` the channels that share with it follow, by channel slug, each
 * only when the page still has room (#2785). In a channel the order is title, then slug.
 *
 * The app's own channel failing fails the list. A sharing channel that could not be read, or not
 * completely, is named in `unavailableChannels`.
 */
export async function buildSpacesListV2(
  query: SpacesListQuery,
  caller: V2Caller,
  /** The channel the edge resolved for the request (#2781 PR 4). */
  channelId: string,
): Promise<{ ok: true; body: SpacesListV2 } | V2BadRequest | V2Failure> {
  const include = parseInclude(query.include, SPACES_LIST_INCLUDE_BLOCKS);
  if (!include.ok) return badInclude(include.unknown, include.allowed);
  const limits = badLimits({
    pageSize: query.pageSize,
    web3SpaceIds: query.web3SpaceIds,
    lists: { web3SpaceIds: query.web3SpaceIds, slugs: query.slugs },
  });
  if (limits) return limits;
  if (query.page !== undefined) {
    return badInput('This list has no page number: send the cursor.');
  }
  if (query.channels !== undefined && query.channels !== 'all') {
    return badInput('channels must be "all" when it is sent.');
  }
  const allChannels = query.channels === 'all';
  const filters = {
    web3SpaceIds: query.web3SpaceIds,
    slugs: query.slugs,
    parentOnly: query.parentOnly,
    omitArchived: query.omitArchived,
    omitSandbox: query.omitSandbox,
  };
  const key = filtersKey({
    ...filters,
    chosen: query.chosen,
    channels: query.channels,
  });
  const from: SpacesCursor | null = query.cursor
    ? decodeSpacesCursor(query.cursor, key)
    : { channel: null, after: null };
  if (!from) {
    return badInput('The cursor is not valid for these filters.');
  }

  const { pageSize } = pageOf({ pageSize: query.pageSize });
  const blocks = {
    governance: include.blocks.has('governance'),
    visibility: include.blocks.has('visibility'),
  };
  const ctx: ReadCtx = { actor: caller, channelId };

  const cannotList = () =>
    toV2Failure({
      ok: false,
      code: 'access_check_failed',
      message: 'Spaces could not be listed right now.',
    });

  let own: ChannelLabel | undefined;
  let sharing: SharingChannel[] = [];
  if (allChannels) {
    try {
      // The person chooses only among their app's own spaces.
      const found = await findSharingChannels(ctx, { ownOnly: query.chosen });
      own = found.own;
      sharing = found.sharing;
    } catch (error) {
      console.error('[api-v2] sharing channels could not be read', {
        channelId,
        ...errorCodes(error),
      });
      return cannotList();
    }
  }

  const data: SpacesListItem[] = [];
  const unavailable: ChannelLabel[] = [];
  let next: SpacesCursor | null = null;
  const last = (items: { title: string; slug: string }[]) => {
    const { title, slug } = items[items.length - 1]!;
    return { title, slug };
  };

  if (from.channel === null) {
    const r = await listSpaces(
      {
        ...filters,
        chosen: query.chosen,
        seek: { after: from.after, limit: pageSize },
        with: blocks,
      },
      ctx,
    );
    if (!r.ok) return toV2Failure(r);
    const { items, hasMore } = r.data;
    data.push(...items.map((item) => (own ? { ...item, channel: own } : item)));
    if (hasMore) next = { channel: null, after: last(items) };
  }

  const start = from.channel;
  const remaining = next
    ? []
    : sharing.filter(({ channel }) => start === null || channel.slug >= start);
  for (const [index, { channel, open }] of remaining.entries()) {
    if (data.length >= pageSize || index >= SHARING_CHANNELS_PER_PAGE) {
      next = { channel: channel.slug, after: null };
      break;
    }
    const source = await withinTime(open(), SOURCE_TIMEOUT_MS).catch(
      (error) => {
        console.error('[api-v2] shared source could not be opened', {
          channel: channel.slug,
          ...errorCodes(error),
        });
        return null;
      },
    );
    if (!source) {
      unavailable.push(channel);
      continue;
    }
    let r: Awaited<ReturnType<typeof listSharedSpaces>>;
    try {
      r = await listSharedSpaces(
        {
          ...filters,
          after: channel.slug === start ? from.after : null,
          limit: pageSize - data.length,
          with: blocks,
        },
        { own: ctx, source },
      );
    } catch (error) {
      // The app's own channel or the platform, not this one.
      console.error('[api-v2] shared spaces could not be checked', {
        channelId,
        ...errorCodes(error),
      });
      return cannotList();
    }
    if (!r.ok) {
      unavailable.push(channel);
      continue;
    }
    const { items, hasMore, incomplete } = r.data;
    if (incomplete) unavailable.push(channel);
    data.push(...items.map((item) => ({ ...item, channel })));
    if (hasMore) {
      next = { channel: channel.slug, after: last(items) };
      break;
    }
  }

  const clock = await readChainClock();
  return {
    ok: true,
    body: {
      data,
      pagination: {
        pageSize,
        nextCursor: next && encodeSpacesCursor(next, key),
      },
      ...(allChannels ? { unavailableChannels: unavailable } : {}),
      asOf: clock.asOf,
      asOfBlock: clock.asOfBlock,
    },
  };
}
