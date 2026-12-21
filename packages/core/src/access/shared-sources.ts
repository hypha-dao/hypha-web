import 'server-only';

import { errorCodes } from '../common/error-codes';
import {
  findChannelLabel,
  findSharedSources,
  findSharedSpaceSource,
  prepareSharedSource,
} from '../control-plane/shared-source';
import {
  createSharedReadCtx,
  createSharedSourceCtx,
} from '../data-access/shared-context';
import { findSpaceHostFieldsBySlug } from '../data-access/spaces';
import type {
  ReadCtx,
  SharedReadCtx,
  SharedSourceCtx,
} from '../data-access/types';
import { failure, type Failure } from './failure';
import { isPubliclyOpen } from './space-read-gate';

/** The scope every shared read needs, in the token and in the share's ceiling. */
const READ_SCOPE = 'spaces:read';

/** Requests read the channels' production sources, on both sides of a share. */
const READ_ENVIRONMENT = 'production';

/** A channel as a response names it. */
export type ChannelLabel = { slug: string; name: string };

export type SharedSpace = {
  /** What the features read the Space with. */
  ctx: SharedReadCtx;
  /** The channel the Space comes from, as a response names it. */
  channel: ChannelLabel;
};

/**
 * The one place that opens another channel's source for a request (#2785). `null` = the slug is not
 * a Space shared with the caller's channel, whatever the reason: the caller answers as for an
 * unknown slug.
 *
 * - The caller's own channel comes first: a slug it has is never looked for elsewhere.
 * - The share is read now, on every request (`findSharedSpaceSource`).
 * - The row in the sharer's database must be the on-chain Space the index recorded for the slug.
 *
 * Each feature still asks the policy, which decides a shared Space as for a visitor. A source that
 * is active but cannot be read is `access_check_failed`, like a level that cannot be read.
 */
export async function openSharedSpace(
  slug: string,
  ctx: ReadCtx,
): Promise<SharedSpace | Failure | null> {
  const caller = ctx.actor;
  if (caller.kind !== 'user' || !caller.via?.scopes.includes(READ_SCOPE))
    return null;
  try {
    if (await findSpaceHostFieldsBySlug(ctx, { slug })) return null;
    const found = await findSharedSpaceSource({
      slug,
      receiverChannelId: ctx.channelId,
      environment: READ_ENVIRONMENT,
    });
    if (!found || found.web3SpaceId === null) return null;
    if (!found.ceiling.includes(READ_SCOPE)) return null;

    // Asked of the chain before the source is opened: while the source cannot be read, a Space that
    // is not open must still answer like an unknown one.
    const open = await isPubliclyOpen(found.web3SpaceId);
    if (open !== true) return open === false ? null : open;

    await prepareSharedSource(found.source);
    const shared = createSharedReadCtx({
      channelId: found.channel.id,
      actor: { kind: 'visitor', address: caller.address },
      web3SpaceId: found.web3SpaceId,
    });
    // Answers only with the Space the index recorded, here and in every lookup the features make.
    if (!(await findSpaceHostFieldsBySlug(shared, { slug }))) return null;
    return {
      ctx: shared,
      channel: { slug: found.channel.slug, name: found.channel.name },
    };
  } catch (error) {
    console.error('[access] shared source could not be read', {
      channelId: ctx.channelId,
      ...errorCodes(error),
    });
    return failure(
      'access_check_failed',
      'The space could not be read right now.',
    );
  }
}

/** A channel that shares with the caller's. Its source is opened only when `open` is called. */
export type SharingChannel = {
  channel: ChannelLabel;
  /** Throws when the source cannot be opened. */
  open: () => Promise<SharedSourceCtx>;
};

/**
 * The caller's channel and those that share with it, for a list across channels (#2785). The shares
 * are read now, on every request; no source is opened yet. Throws when they cannot be read.
 * `ownOnly`: the shares are not looked at.
 */
export async function findSharingChannels(
  ctx: ReadCtx,
  { ownOnly = false }: { ownOnly?: boolean } = {},
): Promise<{ own: ChannelLabel; sharing: SharingChannel[] }> {
  const caller = ctx.actor;
  const mayRead =
    !ownOnly &&
    caller.kind === 'user' &&
    caller.via?.scopes.includes(READ_SCOPE) === true;
  const [own, sources] = await Promise.all([
    findChannelLabel(ctx.channelId),
    mayRead
      ? findSharedSources({
          receiverChannelId: ctx.channelId,
          environment: READ_ENVIRONMENT,
        })
      : [],
  ]);
  if (!own) throw new Error('the channel of the request was not found');
  return {
    own,
    sharing: sources
      .filter(({ ceiling }) => ceiling.includes(READ_SCOPE))
      .map(({ channel, source }) => ({
        channel: { slug: channel.slug, name: channel.name },
        open: async () => {
          await prepareSharedSource(source);
          return createSharedSourceCtx({
            channelId: channel.id,
            actor: {
              kind: 'visitor',
              address: caller.kind === 'user' ? caller.address : null,
            },
          });
        },
      })),
  };
}
