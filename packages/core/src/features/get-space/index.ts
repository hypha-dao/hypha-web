import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  findSpaceById,
  findSpaceHostFieldsBySlug,
  findSpaceWithSubspacesBySlug,
} from '../../data-access/spaces';
import { readSignalWorkflowConfig } from '../../data-access/signals';
import {
  resolveDefaultBoard,
  type SignalWorkflowConfig,
} from '../../coherence/signal-workflow';
import {
  readChainClock,
  readSpaceGovernanceBatch,
  readSpaceVisibilityBatch,
  type SpaceGovernance,
  type SpaceVisibility,
} from '../../access/chain-reads';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess, filterSpacesForCaller } from '../../access/policy';
import { toSpaceFacts as toFacts, type SpaceFacts } from '../space-facts';

export type GetSpaceInput = {
  slug: string;
  /** Optional blocks: each one that cannot be read comes back `null`, never a failed call. */
  with?: { governance?: boolean; visibility?: boolean; counts?: boolean };
};

export type { SpaceFacts };

export type SpaceDetail = SpaceFacts & {
  /** The person chose this space for the client; `false` = only what is public is served. */
  chosen: boolean;
  /**
   * Only the sub-spaces this caller may see (the list rule, applied here). One whose level cannot
   * be read now is left out.
   */
  subspaces: SpaceFacts[];
  /** Slug of the parent, only when the caller may see the parent; otherwise `null`. */
  parentSlug: string | null;
  visibility?: Pick<SpaceVisibility, 'discoverability' | 'access'> | null;
  governance?: Omit<SpaceGovernance, 'memberCount'> | null;
  /** `null` = unknown (no on-chain id or the read failed), never a silent 0. */
  counts?: { memberCount: number | null };
  /**
   * The boards the space groups its signals into (archived ones left out), in their order;
   * `isDefault` marks the board a new signal goes to. Statuses are not part of it: a signal is
   * not a task (#2764).
   */
  signalBoards: { slug: string; name: string; isDefault: boolean }[];
  asOf: string;
  asOfBlock: number | null;
};

function signalBoardsOf(
  config: SignalWorkflowConfig,
): SpaceDetail['signalBoards'] {
  const defaultBoard = resolveDefaultBoard(config);
  return config.boards
    .filter((board) => !board.archived)
    .sort((a, b) => a.position - b.position)
    .map((board) => ({
      slug: board.slug,
      name: board.name,
      isDefault: board.slug === defaultBoard,
    }));
}

/** A parent the caller cannot see (or that cannot be read) is reported as no parent. */
async function visibleParentSlug(
  parentId: number | null | undefined,
  ctx: ReadCtx,
): Promise<string | null> {
  if (parentId == null) return null;
  try {
    const parent = await findSpaceById(ctx, { id: parentId });
    if (!parent) return null;
    const { visible } = await filterSpacesForCaller([parent], ctx, {
      publicData: true,
    });
    return visible[0]?.slug ?? null;
  } catch (error) {
    console.error('[features] parent lookup failed', error);
    return null;
  }
}

/**
 * Feature function "get space": one space the caller may see. The access policy runs on the
 * light host lookup BEFORE the heavy load; a space the caller may not see is `not_found`,
 * the same answer as an unknown slug.
 */
export async function getSpace(
  { slug, with: blocks = {} }: GetSpaceInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: SpaceDetail } | Failure> {
  try {
    const host = await findSpaceHostFieldsBySlug(ctx, { slug });
    if (!host) return failure('not_found', 'Space not found');

    const decision = await decideSpaceAccess(host, ctx, {
      publicData: 'open',
    });
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }

    const space = await findSpaceWithSubspacesBySlug(ctx, { slug });
    // The access decision was made on `host`; the loaded space must be that same space.
    if (!space || space.id !== host.id) {
      return failure('not_found', 'Space not found');
    }

    const id = typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null;
    const wantsGovernance =
      blocks.governance === true || blocks.counts === true;

    // The access check passed: an optional block whose chain read is rejected is `null`
    // (unknown), never a failed request and never a silent 0.
    const optional = <T>(read: Promise<T>): Promise<T | null> =>
      read.catch((error) => {
        console.error('[features] optional chain read failed', error);
        return null;
      });
    const [visibility, governance, clock, siblings, parentSlug, workflow] =
      await Promise.all([
        blocks.visibility === true && id !== null
          ? optional(readSpaceVisibilityBatch([id]))
          : Promise.resolve(null),
        wantsGovernance && id !== null
          ? optional(readSpaceGovernanceBatch([id]))
          : Promise.resolve(null),
        readChainClock(),
        filterSpacesForCaller(space.subspaces ?? [], ctx, {
          publicData: true,
        }),
        visibleParentSlug(space.parentId, ctx),
        // A database read on the checked space: if it fails, the call fails.
        readSignalWorkflowConfig(ctx, { spaceId: host.id }),
      ]);
    // The sub-spaces leave the feature filtered per caller, like any list.
    if (siblings.levelsUnreadable) {
      return failure(
        'access_check_failed',
        'The space could not be read right now.',
      );
    }

    const out: SpaceDetail = {
      ...toFacts(space),
      chosen: decision.publicOnly !== true,
      subspaces: siblings.visible.map(toFacts),
      parentSlug,
      signalBoards: signalBoardsOf(workflow),
      asOf: clock.asOf,
      asOfBlock: clock.asOfBlock,
    };
    const v = id !== null ? visibility?.get(id) : undefined;
    const g = id !== null ? governance?.get(id) : undefined;
    if (blocks.visibility === true) {
      out.visibility = v
        ? { discoverability: v.discoverability, access: v.access }
        : null;
    }
    if (blocks.governance === true) {
      if (g) {
        const { memberCount: _memberCount, ...rest } = g;
        void _memberCount;
        out.governance = rest;
      } else {
        out.governance = null;
      }
    }
    if (blocks.counts === true) {
      out.counts = { memberCount: g ? g.memberCount : null };
    }
    return { ok: true, data: out };
  } catch (error) {
    console.error('[features] get space failed', error);
    return failure(
      'access_check_failed',
      'The space could not be read right now.',
    );
  }
}
