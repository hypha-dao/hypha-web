import 'server-only';

import {
  readAcceptedCountBatch,
  readSpaceGovernanceBatch,
  type SpaceGovernance,
  type SpaceVisibility,
} from '../../access/chain-reads';
import { failure, type Failure } from '../../access/failure';
import { filterSharedList } from '../../access/policy';
import { withinTime } from '../../common/within-time';
import { loggableError } from '../../data-access/shared-context';
import {
  findExistingSlugs,
  listSharedSourceSpaces,
} from '../../data-access/spaces';
import type { ReadCtx, SharedSourceCtx } from '../../data-access/types';
import type { Space } from '../../space/types';
import { isSpaceArchived } from '../../space/utils';
import type {
  SpaceGovernanceFacts,
  SpaceVisibilityFacts,
} from '../list-spaces';
import { toSharedSpaceFacts, type SharedSpaceFacts } from '../space-facts';
import { spacesAfter, type SpacePosition } from '../space-order';

export type ListSharedSpacesInput = {
  web3SpaceIds?: number[];
  slugs?: string[];
  parentOnly?: boolean;
  /** The product rule: the `archived` flag or a member count of 0. */
  omitArchived?: boolean;
  omitSandbox?: boolean;
  /** Where the previous page ended in this channel; `null` = from its first space. */
  after: SpacePosition | null;
  limit: number;
  with?: { governance?: boolean; visibility?: boolean };
};

/** `memberCount` and `documentCount` are absent when they could not be read, never a silent 0. */
export type ListedSharedSpace = SharedSpaceFacts & {
  /** Always `false`: the person chooses only spaces of the app's own channel. */
  chosen: false;
  visibility?: SpaceVisibilityFacts | null;
  governance?: SpaceGovernanceFacts | null;
};

/**
 * A sharing channel whose database takes longer than this to open, or then to give its spaces, counts
 * as one that cannot be read. Only its own database is timed: the person's channel, the platform and
 * the chain are not its doing, and have the limits they have everywhere.
 */
export const SOURCE_TIMEOUT_MS = 5_000;

/** Checking a long list goes on in the next page once it has taken this and found something. */
export const CHECK_BUDGET_MS = 5_000;

/** The counts shown on the items are left out when they take longer than this. */
const COUNTS_TIMEOUT_MS = 5_000;

/** How many spaces are checked at a time until the page is full. */
const CHUNK = 100;

/**
 * Feature function "list shared spaces" (#2785): one page of the publicly listed spaces of a channel
 * that shares with the person's, by title and slug. `source` reads the sharing channel, `own` the
 * person's. Only what the page needs is read from the chain. A slug the person's channel has is left
 * out, as opening it answers with that channel's space.
 *
 * `hasMore` = the next page goes on after the last item. A page that ends early ends at a listed space,
 * so that a cursor never names one that may not be listed.
 *
 * `incomplete` = some space was left out because its level or member count could not be read.
 *
 * `access_check_failed` = the sharing channel could not be read. The person's own channel or the
 * platform failing is not that channel's doing: it throws, and the caller fails the whole list.
 */
export async function listSharedSpaces(
  input: ListSharedSpacesInput,
  { own, source }: { own: ReadCtx; source: SharedSourceCtx },
): Promise<
  | {
      ok: true;
      data: {
        items: ListedSharedSpace[];
        hasMore: boolean;
        incomplete: boolean;
      };
    }
  | Failure
> {
  const unavailable = failure(
    'access_check_failed',
    'Spaces could not be listed right now.',
  );
  const failed = (error: unknown) => {
    console.error(
      '[features] list shared spaces failed',
      loggableError(source, error),
    );
    return null;
  };
  const rows = await withinTime(
    listSharedSourceSpaces(source, {
      web3SpaceIds: input.web3SpaceIds,
      slugs: input.slugs,
      parentOnly: input.parentOnly,
    }),
    SOURCE_TIMEOUT_MS,
  ).catch(failed);
  if (!rows) return unavailable;
  const candidates = spacesAfter(
    rows.filter(
      (space) =>
        !(input.omitSandbox && space.flags?.includes('sandbox')) &&
        !(input.omitArchived && isSpaceArchived(space)),
    ),
    input.after,
  );

  const found: Space[] = [];
  const levels = new Map<number, SpaceVisibility>();
  const governance = new Map<number, SpaceGovernance>();
  let incomplete = false;
  let endedEarly = false;
  const checksFrom = Date.now();
  for (
    let start = 0;
    start < candidates.length && found.length <= input.limit;
    start += CHUNK
  ) {
    const chunk = candidates.slice(start, start + CHUNK);
    const taken = await findExistingSlugs(
      own,
      chunk.map((space) => space.slug),
    );
    const checked = await filterSharedList(
      chunk.filter((space) => !taken.has(space.slug)),
      source,
    );
    // Without the levels of these, the list would be short without saying so.
    if (checked.levelsUnreadable) return unavailable;
    incomplete ||= checked.levelsIncomplete;
    for (const [id, level] of checked.levels) levels.set(id, level);
    let { visible } = checked;
    if (input.omitArchived && visible.length > 0) {
      const read = await readSpaceGovernanceBatch(idsOf(visible)).catch(failed);
      // Without any count the filter cannot be applied: that is not "no archived spaces".
      if (!read || read.size === 0) return unavailable;
      for (const [id, facts] of read) governance.set(id, facts);
      incomplete ||= visible.some((space) => !read.has(space.web3SpaceId!));
      visible = visible.filter(
        (space) => (read.get(space.web3SpaceId!)?.memberCount ?? 0) > 0,
      );
    }
    found.push(...visible);
    endedEarly =
      found.length > 0 &&
      start + CHUNK < candidates.length &&
      Date.now() - checksFrom >= CHECK_BUDGET_MS;
    if (endedEarly) break;
  }

  const page = found.slice(0, input.limit);
  const missing = idsOf(page).filter((id) => !governance.has(id));
  // Shown on each item: one that cannot be read is left out, never a failed list.
  const optional = <T>(read: Promise<Map<number, T>>) =>
    withinTime(read, COUNTS_TIMEOUT_MS).catch((error) => {
      console.error(
        '[features] optional chain read failed',
        loggableError(source, error),
      );
      return new Map<number, T>();
    });
  const [rest, documents] = await Promise.all([
    optional(readSpaceGovernanceBatch(missing)),
    optional(readAcceptedCountBatch(idsOf(page))),
  ]);
  for (const [id, facts] of rest) governance.set(id, facts);

  const items = page.map((space) => {
    const id = space.web3SpaceId!;
    const { memberCount, ...facts } = governance.get(id) ?? {
      memberCount: undefined,
    };
    const out: ListedSharedSpace = {
      ...toSharedSpaceFacts({
        ...space,
        memberCount,
        documentCount: documents.get(id),
      }),
      chosen: false,
    };
    if (input.with?.visibility) {
      const level = levels.get(id);
      out.visibility = level
        ? { discoverability: level.discoverability, access: level.access }
        : null;
    }
    if (input.with?.governance) {
      out.governance = 'quorum' in facts ? facts : null;
    }
    return out;
  });
  return {
    ok: true,
    data: {
      items,
      hasMore: endedEarly || found.length > input.limit,
      incomplete,
    },
  };
}

function idsOf(spaces: Space[]): number[] {
  return spaces
    .map((space) => space.web3SpaceId)
    .filter((id): id is number => typeof id === 'number');
}
