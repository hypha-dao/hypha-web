import 'server-only';

import { findOwnedSlugs } from '../data-access/space-index';
import type {
  ReadCtx,
  SharedReadCtx,
  SharedSourceCtx,
} from '../data-access/types';
import type { Caller } from './caller';
import { failure, type Failure } from './failure';
import { authorizeSpaceRead } from './space-read-gate';
import { filterSpacesForViewer } from './viewer-access';
import type { SpaceVisibility } from './chain-reads';

/**
 * The access policy (G1): the ONE place that decides how much of a space a caller may
 * see. Every feature function asks it before it fetches content, and lists are filtered
 * through it before paging and before any aggregate.
 *
 * It composes, in this order, and the strictest answer wins:
 *   1. the CHOICE the person made for this client (`caller.via.spaceGrants`; `null` = all
 *      their spaces). The choice adds access, it does not hide what is public (#2785): a space
 *      they did not choose is decided as for a GUEST, so only its public settings count and the
 *      person's own relations never open more. And only for a feature that says it serves public
 *      data (`publicData`); for every other feature an unchosen space does not exist;
 *   2. the on-chain id rule: a caller that arrived through the authorization server
 *      (`via` set) is refused spaces with no on-chain id, because they have no access level
 *      to evaluate (fail closed). The API's own callers keep v1's behaviour;
 *   3. the TRANSPARENCY MATRIX (the existing four-level rule: PUBLIC, NETWORK,
 *      ORGANISATION, SPACE);
 *   4. later, the CHANNEL level (K54, #2558): which clients may list a space.
 *
 * A space SHARED from another channel (#2785) arrives with its own context (`SharedReadCtx`), made
 * only after the share was checked. It is decided like an unchosen space, as for a guest, and only
 * for a feature that says it serves shared spaces (`sharedData`; `publicData` is not enough). Its
 * ids belong to the other channel's database, so the person's choice is never compared with them.
 *
 * Three outcomes: `full`, `minimal`, `none`. The default is `none`: anything the policy
 * cannot establish is refused. `minimal` is reserved for a named feature function with an
 * explicit field allowlist and a documented reason. One feature gets it: "get my membership",
 * for an unchosen space that is publicly listed but not publicly open (`'listed'` below).
 */
export type AccessOutcome = 'full' | 'minimal' | 'none';

export type SpaceAccessDecision =
  | {
      outcome: 'full' | 'minimal';
      /** Set when the person did not choose this space: access comes from its public settings. */
      publicOnly?: true;
    }
  | { outcome: 'none'; failure: Failure };

/**
 * How a feature serves a space the person did not choose for this client. Absent = not at all.
 * `'open'`: when the space is publicly open (access level). `'listed'`: also when it is only
 * publicly listed (discoverability), answered as `minimal`.
 * The features that pass it are listed in `features/__tests__/chosen-spaces.test.ts`.
 */
export type PublicData = 'open' | 'listed';

type SpaceRef = { id: number; web3SpaceId: number | null | undefined };

const DENY: SpaceAccessDecision = {
  outcome: 'none',
  failure: failure('not_found', 'Space not found'),
};

/** True when the caller came through the authorization server and is held to the strict rules. */
export function isGrantAwareCaller(caller: Caller): boolean {
  return caller.kind === 'user' && caller.via !== undefined;
}

/**
 * True only when the caller came through the authorization server and its token carries `scope`.
 * Fail closed: a caller without `via` (a guest, or the API's own bearer) holds no OAuth scope and
 * is refused. A write checks this AND the space grant AND the person's own rights; never use
 * `grantsAllow` alone for a write, it allows callers without `via`.
 */
export function hasScope(caller: Caller, scope: string): boolean {
  return (
    caller.kind === 'user' &&
    caller.via !== undefined &&
    caller.via.scopes.includes(scope)
  );
}

/**
 * Whether the person chose this space for the client: always true with "all my spaces" and for a
 * caller without `via`, where there is no choice to apply. It says nothing about access.
 */
export function isSpaceChosen(caller: Caller, spaceId: number): boolean {
  if (caller.kind !== 'user' || !caller.via) return true;
  const grants = caller.via.spaceGrants;
  return grants === null || grants.includes(spaceId);
}

/** The request as a stranger would make it: what an unchosen space is decided on. */
const asGuest = ({
  channelId,
}: ReadCtx | SharedReadCtx | SharedSourceCtx): ReadCtx => ({
  channelId,
  actor: { kind: 'guest' },
});

/** True when the read is of a space another channel shares. */
export function isSharedRead(
  ctx: ReadCtx | SharedReadCtx,
): ctx is SharedReadCtx {
  return ctx.actor.kind === 'visitor';
}

/**
 * An unchosen space: its public settings or nothing, and a refusal never says which.
 * One accepted exception: while its level cannot be read it answers `access_check_failed`, as for
 * any visitor, and an unknown slug answers `not_found`. So for that time an app can tell that the
 * space exists, and nothing else about it. `not_found` would report public spaces as missing.
 */
async function decideUnchosenSpace(
  space: SpaceRef,
  ctx: ReadCtx | SharedReadCtx,
  publicData: PublicData | undefined,
): Promise<SpaceAccessDecision> {
  if (!publicData || space.web3SpaceId == null) return DENY;
  const guest = asGuest(ctx);
  const gate = await authorizeSpaceRead(space, guest);
  if (gate.ok) return { outcome: 'full', publicOnly: true };
  if (gate.code === 'access_check_failed') {
    return { outcome: 'none', failure: gate };
  }
  if (publicData === 'listed') {
    const { visible } = await filterSpacesForViewer([space], guest);
    if (visible.length > 0) return { outcome: 'minimal', publicOnly: true };
  }
  return DENY;
}

/**
 * Decide access to one space.
 * `publicData` marks a feature that also serves spaces the person did not choose, when they are
 * public; without it such a space is `not_found`.
 * `sharedData` marks one that also serves spaces shared from another channel, when they are publicly
 * open; being publicly listed is never enough there.
 * `matrix: false` skips the transparency matrix for features whose answer is about the
 * caller (a membership read for the API), while grants and the on-chain id rule still apply.
 */
export async function decideSpaceAccess(
  space: SpaceRef,
  ctx: ReadCtx | SharedReadCtx,
  options: {
    matrix?: boolean;
    publicData?: PublicData;
    sharedData?: true;
  } = {},
): Promise<SpaceAccessDecision> {
  if (isSharedRead(ctx)) {
    return options.sharedData === true
      ? decideUnchosenSpace(space, ctx, 'open')
      : DENY;
  }
  const caller = ctx.actor;
  if (!isSpaceChosen(caller, space.id)) {
    return decideUnchosenSpace(space, ctx, options.publicData);
  }
  if (isGrantAwareCaller(caller) && space.web3SpaceId == null) return DENY;
  if (options.matrix === false) return { outcome: 'full' };

  const gate = await authorizeSpaceRead(space, ctx);
  if (gate.ok) return { outcome: 'full' };
  return { outcome: 'none', failure: gate };
}

/**
 * Filter a list of spaces for a caller. The matrix decides the chosen spaces (it already drops
 * spaces with no on-chain id or an unreadable level). With `publicData` the unchosen ones stay
 * when a guest would see them listed; without it they are dropped. The order is kept. Run BEFORE
 * paging and aggregates.
 */
export async function filterSpacesForCaller<
  T extends { id: number; web3SpaceId?: number | null },
>(
  spaces: T[],
  ctx: ReadCtx,
  options: { publicData?: true } = {},
): Promise<{
  visible: T[];
  levels: Map<number, SpaceVisibility>;
  /** True when spaces were considered but NO access level could be read: the list is not
   *  "empty", the check failed (and everything stayed hidden). */
  levelsUnreadable: boolean;
  /** The same for the spaces the person did not choose. A feature about one chosen space goes on
   *  without them; a list must fail, or it would come back short without saying so. */
  publicUnreadable: boolean;
}> {
  const chosen = spaces.filter((space) => isSpaceChosen(ctx.actor, space.id));
  const unchosen =
    options.publicData === true && chosen.length < spaces.length
      ? spaces.filter((space) => !isSpaceChosen(ctx.actor, space.id))
      : [];
  const none = {
    visible: [] as T[],
    levels: new Map<number, SpaceVisibility>(),
  };
  const [own, open] = await Promise.all([
    filterSpacesForViewer(chosen, ctx),
    unchosen.length > 0 ? filterSpacesForViewer(unchosen, asGuest(ctx)) : none,
  ]);
  const unreadable = (group: T[], levels: Map<number, SpaceVisibility>) =>
    levels.size === 0 &&
    group.some((space) => typeof space.web3SpaceId === 'number');
  const levels = new Map([...own.levels, ...open.levels]);
  const visible = new Set([...own.visible, ...open.visible]);
  return {
    visible: spaces.filter((space) => visible.has(space)),
    levels,
    levelsUnreadable: unreadable(chosen, own.levels),
    publicUnreadable: unreadable(unchosen, open.levels),
  };
}

/**
 * The spaces of a sharing channel that may be listed: each must be publicly listed, and be the
 * space the index says that channel owns under that slug. One whose level cannot be read now is
 * left out: `levelsIncomplete` = this happened to some, `levelsUnreadable` = to all, so the answer is
 * not "none", the check failed.
 */
export async function filterSharedList<
  T extends { slug: string; web3SpaceId?: number | null },
>(
  spaces: T[],
  ctx: SharedReadCtx | SharedSourceCtx,
): Promise<{
  visible: T[];
  levels: Map<number, SpaceVisibility>;
  levelsUnreadable: boolean;
  levelsIncomplete: boolean;
}> {
  if (spaces.length === 0) {
    return {
      visible: [],
      levels: new Map(),
      levelsUnreadable: false,
      levelsIncomplete: false,
    };
  }
  const owned = await findOwnedSlugs(
    ctx.channelId,
    spaces.map((space) => space.slug),
  );
  const indexed = spaces.filter(
    ({ slug, web3SpaceId }) =>
      web3SpaceId != null && owned.get(slug) === web3SpaceId,
  );
  const { visible, levels } = await filterSpacesForViewer(
    indexed,
    asGuest(ctx),
  );
  return {
    visible,
    levels,
    levelsUnreadable: indexed.length > 0 && levels.size === 0,
    levelsIncomplete: indexed.some((space) => !levels.has(space.web3SpaceId!)),
  };
}

/** The same for the spaces around a shared one (sub-spaces, parent) that may be named with it. */
export async function filterSharedSpaces<
  T extends { slug: string; web3SpaceId?: number | null },
>(spaces: T[], ctx: SharedReadCtx): Promise<T[]> {
  return (await filterSharedList(spaces, ctx)).visible;
}
