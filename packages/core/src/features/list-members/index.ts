import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import {
  findPeopleByAddresses,
  findSpacesByAddresses,
  type RosterPersonRow,
  type RosterSpaceRow,
} from '../../data-access/members';
import { readSpaceRoster } from '../../access/chain-reads';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess, filterSpacesForCaller } from '../../access/policy';

export const MEMBERS_PAGE_MAX = 100;

export type ListMembersInput = {
  spaceSlug: string;
  /** Case-insensitive text found in a person's name or handle, or a member space's title. */
  query?: string;
  /** `members`: only on-chain members; `delegates`: only delegates. Absent: both. */
  only?: 'members' | 'delegates';
  paging: { offset: number; limit: number };
};

/**
 * One entry of the list. Never an address, an email, an account or person id, or a Matrix id:
 * the person is named by profile text only, and that text is dropped when it looks like an id.
 */
export type MemberItem =
  | {
      kind: 'person';
      /** Full name, else nickname; null when unknown or when it looks like an id. */
      name: string | null;
      /** The profile slug (the last part of the profile link); null when it looks like an id. */
      handle: string | null;
      isMember: boolean;
      isDelegate: boolean;
      /** True for the signed-in person. */
      isMe: boolean;
    }
  | {
      kind: 'space';
      slug: string;
      /** Null when it looks like an id. */
      title: string | null;
      isMember: boolean;
      isDelegate: boolean;
    };

export type ListMembersData = {
  spaceSlug: string;
  items: MemberItem[];
  /** Entries matching the filters, across all pages. */
  total: number;
  /** The whole space, whatever the filters. */
  counts: {
    /** On-chain members: people, member spaces and addresses without a profile. */
    members: number;
    /** Delegates who act for at least one member. */
    delegates: number;
    /** Addresses with no Hypha profile and no space: counted, never listed. */
    withoutProfile: number;
    /** Member or delegate spaces that are archived or hidden from the caller: only counted. */
    hiddenSpaces: number;
  };
  /** False when the space has more delegates than are checked; some may be missing. */
  delegatesComplete: boolean;
  asOf: string;
};

/** Text that carries an identifier instead of a name: an email, a wallet, an account or chat id. */
const ID_PATTERNS = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /0x[0-9a-f]{40}/i,
  /did:[a-z0-9]+:/i,
  /@[^\s:@]+:[^\s]+/,
];
export const looksLikeAnId = (text: string) =>
  ID_PATTERNS.some((pattern) => pattern.test(text));

export const cleanProfileText = (
  value: string | null | undefined,
): string | null => {
  const text = value?.trim();
  return text && !looksLikeAnId(text) ? text : null;
};

export function personName(row: RosterPersonRow): string | null {
  const full = [row.name, row.surname]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return cleanProfileText(full) ?? cleanProfileText(row.nickname);
}

const sortKey = (item: MemberItem) =>
  (item.kind === 'person'
    ? item.name ?? item.handle
    : item.title
  )?.toLocaleLowerCase('en') ?? null;

function compareItems(a: MemberItem, b: MemberItem): number {
  const ka = sortKey(a);
  const kb = sortKey(b);
  if (ka !== kb) {
    if (ka === null) return 1;
    if (kb === null) return -1;
    return ka.localeCompare(kb, 'en');
  }
  if (a.kind !== b.kind) return a.kind === 'person' ? -1 : 1;
  const ta = a.kind === 'person' ? a.handle ?? '' : a.slug;
  const tb = b.kind === 'person' ? b.handle ?? '' : b.slug;
  return ta.localeCompare(tb, 'en');
}

/**
 * Feature function "list a space's members" (#2610 batch 4a): who is in a space, to mention,
 * address or assign them. In order: the space and its read rule (as `getSpace`), then the space's
 * members and delegates read fresh from the chain, then who each address is in Hypha. Listed:
 * people who are members, or delegates acting for at least one member, and member spaces the
 * caller may see. Addresses without a profile and hidden spaces are only counted. Reading the
 * list notifies nobody.
 */
export async function listMembers(
  input: ListMembersInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListMembersData } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  try {
    const space = await findSpaceHostFieldsBySlug(ctx, {
      slug: input.spaceSlug,
    });
    if (!space) return failure('not_found', 'Space not found');
    const decision = await decideSpaceAccess(space, ctx, {
      publicData: 'open',
    });
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }
    if (typeof space.web3SpaceId !== 'number') {
      return failure('not_found', 'Space not found');
    }

    let roster: Awaited<ReturnType<typeof readSpaceRoster>>;
    try {
      roster = await readSpaceRoster(space.web3SpaceId);
    } catch (error) {
      console.error('[features] member roster chain read failed', {
        spaceId: space.id,
        error: error instanceof Error ? error.name : 'unknown',
      });
      return failure(
        'chain_read_failed',
        'The members could not be read from the chain.',
      );
    }
    const asOf = new Date().toISOString();

    const memberSet = new Set(roster.members);
    const delegateSet = new Set(roster.delegates);
    const addresses = [...new Set([...roster.members, ...roster.delegates])];

    const [personRows, spaceRows] = await Promise.all([
      findPeopleByAddresses(ctx, { addresses }),
      findSpacesByAddresses(ctx, { addresses }),
    ]);
    const personByAddress = new Map<string, RosterPersonRow>();
    for (const row of personRows) {
      if (!personByAddress.has(row.address)) {
        personByAddress.set(row.address, row);
      }
    }
    const spaceByAddress = new Map<string, RosterSpaceRow>();
    for (const row of spaceRows) {
      // A person wins over a space for the same address, as in the app's roster.
      if (
        !personByAddress.has(row.address) &&
        !spaceByAddress.has(row.address)
      ) {
        spaceByAddress.set(row.address, row);
      }
    }

    // Member spaces are listed only where the caller may see them (grants and visibility);
    // archived ones are only counted.
    const candidateSpaces = [...spaceByAddress.values()].filter(
      (row) => !row.archived,
    );
    const visibleSpaceIds = new Set<number>();
    if (candidateSpaces.length > 0) {
      const filteredSpaces = await filterSpacesForCaller(candidateSpaces, ctx, {
        publicData: true,
      });
      if (filteredSpaces.levelsUnreadable) {
        // Not "hidden": nobody could check.
        return failure(
          'access_check_failed',
          'The members could not be read right now.',
        );
      }
      for (const row of filteredSpaces.visible) visibleSpaceIds.add(row.id);
    }

    const all: MemberItem[] = [];
    let withoutProfile = 0;
    let hiddenSpaces = 0;
    for (const address of addresses) {
      const isMember = memberSet.has(address);
      const isDelegate = delegateSet.has(address);
      const person = personByAddress.get(address);
      if (person) {
        all.push({
          kind: 'person',
          name: personName(person),
          handle: cleanProfileText(person.slug),
          isMember,
          isDelegate,
          isMe: person.id === caller.person.id,
        });
        continue;
      }
      const memberSpace = spaceByAddress.get(address);
      if (memberSpace) {
        if (visibleSpaceIds.has(memberSpace.id)) {
          all.push({
            kind: 'space',
            slug: memberSpace.slug,
            title: cleanProfileText(memberSpace.title),
            isMember,
            isDelegate,
          });
        } else {
          hiddenSpaces += 1;
        }
        continue;
      }
      withoutProfile += 1;
    }

    const query = input.query?.trim().toLocaleLowerCase('en');
    const filtered = all.filter((item) => {
      if (input.only === 'members' && !item.isMember) return false;
      if (input.only === 'delegates' && !item.isDelegate) return false;
      if (!query) return true;
      const texts =
        item.kind === 'person' ? [item.name, item.handle] : [item.title];
      return texts.some((text) =>
        text?.toLocaleLowerCase('en').includes(query),
      );
    });
    filtered.sort(compareItems);

    const limit = Math.max(1, Math.min(MEMBERS_PAGE_MAX, input.paging.limit));
    const offset = Math.max(0, input.paging.offset);
    return {
      ok: true,
      data: {
        spaceSlug: space.slug,
        items: filtered.slice(offset, offset + limit),
        total: filtered.length,
        counts: {
          members: roster.members.length,
          delegates: roster.delegates.length,
          withoutProfile,
          hiddenSpaces,
        },
        delegatesComplete: roster.delegatesComplete,
        asOf,
      },
    };
  } catch (error) {
    console.error('[features] list members failed', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return failure(
      'access_check_failed',
      'The members could not be read right now.',
    );
  }
}
