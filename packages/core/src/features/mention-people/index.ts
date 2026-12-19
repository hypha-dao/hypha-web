import 'server-only';

import { createHash } from 'node:crypto';
import { z } from 'zod';

import type { DataRequest } from '../../data-access/types';
import {
  findPeopleByAddresses,
  type RosterPersonRow,
} from '../../data-access/members';
import { findPersonMatrixAccount } from '../../data-access/signal-discussions';
import {
  joinPersonToRoom,
  openBotMatrix,
  type RoomSession,
} from '../../data-access/person-matrix';
import { readSpaceRoster } from '../../access/chain-reads';
import { failure, type Failure } from '../../access/failure';
import { mentionsContentFromUserIds } from '../../matrix/mentions';
import { cleanProfileText, personName } from '../list-members';

/** People one call may name. Each one is added to the discussion and is notified. */
export const MENTION_MAX = 10;

/** The profile slugs (`handle` of `hypha_list_members`) of the people to tag. */
export const mentionSchema = z
  .array(z.string().trim().min(1).max(120))
  .max(MENTION_MAX)
  .optional();

export const MENTION_RULE = `At most ${MENTION_MAX} people, each a member or delegate of the space, named by the profile slug (\`handle\`) that \`hypha_list_members\` gives.`;

/** Why a named person was not tagged, in fixed words. Never an id. */
export type NotMentionedReason =
  | 'no_chat_account'
  | 'not_added'
  | 'pending'
  | 'discussion_not_ready'
  | 'not_connected'
  | 'already_created';

/** What a call did with `mention`: names only. */
export type MentionOutcome = {
  mentioned: string[];
  notMentioned: { name: string; reason: NotMentionedReason }[];
};

export type MentionTarget = {
  /** The name shown to the person and the AI app. */
  name: string;
  personId: number;
  /** The person's chat account in this environment; null when they have none. Never shown. */
  matrixUserId: string | null;
};

/** A name for the answer: profile text, never an id. */
const shownName = (row: RosterPersonRow): string =>
  personName(row) ?? cleanProfileText(row.slug) ?? 'A member';

/**
 * Format and control characters, and the other invisible ones the MCP sanitiser removes from the
 * handles of `hypha_list_members` (zero-width, bidi, fillers, variation selectors, tags).
 */
const INVISIBLE_IN_HANDLE =
  /[\p{Cf}\p{Cc}\u115f\u1160\u3164\uffa0]|\u034f|\u17b4|\u17b5|\u180b|\u180c|\u180d/gu;

/** A handle as the member list shows it, compared without case. */
export const visibleHandle = (slug: string): string =>
  slug.replace(INVISIBLE_IN_HANDLE, '').trim().toLowerCase();

/**
 * What identifies a handle however `hypha_list_members` rewrote it for display (invisible
 * characters removed, brackets and angle brackets swapped, links replaced): its letters and
 * digits only, in a normal form, without case. Two slugs with the same key can show the same
 * handle, so naming one of them cannot tell them apart. A slug with no letter or digit (symbols
 * or emoji only) falls back to its visible form.
 */
export const handleKey = (slug: string): string => {
  // Normalising can turn one invisible character into another (U+3164 into U+1160), so they are
  // removed before and after it.
  const stripped = slug
    .replace(INVISIBLE_IN_HANDLE, '')
    .normalize('NFKC')
    .replace(INVISIBLE_IN_HANDLE, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
  // With no letter or digit the visible form is the key, as the list shows it: its brackets and
  // angle brackets are swapped for look-alikes.
  return (
    stripped ||
    visibleHandle(slug)
      .replace(/\[/g, '(')
      .replace(/\]/g, ')')
      .replace(/</g, '\u2039')
      .replace(/>/g, '\u203a')
  );
};

export type HandleField =
  | 'mention'
  | 'assignees'
  | 'lead'
  | 'members'
  | 'owner'
  | 'accountManager'
  | 'teamMembers';

const HANDLE_FIELDS: Record<
  HandleField,
  { missing: string; roster: string; ambiguous: string }
> = {
  mention: {
    missing: 'mention',
    roster: 'mentionRoster',
    ambiguous: 'mentionAmbiguous',
  },
  assignees: {
    missing: 'assignees',
    roster: 'assigneesRoster',
    ambiguous: 'assigneesAmbiguous',
  },
  lead: {
    missing: 'lead',
    roster: 'leadRoster',
    ambiguous: 'leadAmbiguous',
  },
  members: {
    missing: 'members',
    roster: 'membersRoster',
    ambiguous: 'membersAmbiguous',
  },
  owner: {
    missing: 'owner',
    roster: 'ownerRoster',
    ambiguous: 'ownerAmbiguous',
  },
  accountManager: {
    missing: 'accountManager',
    roster: 'accountManagerRoster',
    ambiguous: 'accountManagerAmbiguous',
  },
  teamMembers: {
    missing: 'teamMembers',
    roster: 'teamMembersRoster',
    ambiguous: 'teamMembersAmbiguous',
  },
};

/**
 * People named by the profile slug `hypha_list_members` shows as `handle`. They must be a
 * member or a delegate of the checked space (read fresh from the chain). Order and duplicates
 * of the input are kept out: each person once, in the order named. A slug that is no member
 * or delegate refuses the whole call. Nothing is written.
 */
export async function resolveHandlesToPeople(
  request: DataRequest,
  {
    web3SpaceId,
    slugs,
    field,
  }: {
    web3SpaceId: number | null | undefined;
    slugs: readonly string[];
    field: HandleField;
  },
): Promise<{ ok: true; people: RosterPersonRow[] } | Failure> {
  const wanted = [...new Map(slugs.map((s) => [visibleHandle(s), s])).values()];
  if (wanted.length === 0) return { ok: true, people: [] };
  const fields = HANDLE_FIELDS[field];
  const notMember = (slug: string) =>
    failure(
      'invalid_input',
      `"${slug}" is not a member or delegate of this space. Use a handle from hypha_list_members.`,
      { field: fields.missing },
    );
  if (typeof web3SpaceId !== 'number') {
    return failure(
      'invalid_input',
      field === 'assignees'
        ? 'This space has no on-chain members to assign.'
        : field === 'mention'
        ? 'This space has no on-chain members to mention.'
        : 'This space has no on-chain members to name.',
      { field: fields.roster },
    );
  }

  let rows: RosterPersonRow[];
  try {
    const roster = await readSpaceRoster(web3SpaceId);
    const addresses = [...new Set([...roster.members, ...roster.delegates])];
    rows = await findPeopleByAddresses(request, { addresses });
  } catch (error) {
    console.error('[features] mention roster read failed', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return failure(
      'chain_read_failed',
      'The members could not be read from the chain.',
    );
  }
  // A handle is matched by its key, not as typed: the handle the AI app was given is the one
  // `hypha_list_members` showed, which may differ from the slug. Two different people with the
  // same key are never guessed between: naming either refuses the call.
  const byKey = new Map<string, Map<number, RosterPersonRow>>();
  for (const row of rows) {
    if (!row.slug) continue;
    const key = handleKey(row.slug);
    if (!key) continue;
    const group = byKey.get(key) ?? new Map<number, RosterPersonRow>();
    group.set(row.id, row);
    byKey.set(key, group);
  }
  const named = new Map<number, RosterPersonRow>();
  for (const slug of wanted) {
    const group = byKey.get(handleKey(slug));
    if (!group || group.size === 0) return notMember(slug);
    if (group.size > 1) {
      return failure(
        'invalid_input',
        'Two people in this space have handles that look the same.',
        { field: fields.ambiguous },
      );
    }
    const [row] = [...group.values()];
    named.set(row!.id, row!);
  }
  return { ok: true, people: [...named.values()] };
}

/**
 * The people named by their profile slug, who must be a member or a delegate of the checked
 * space (read fresh from the chain, as the member list is). Order and duplicates of the input
 * are kept out: each person once, in the order named. A slug that is no member or delegate
 * refuses the whole call, naming the slug the caller sent. Nothing is written.
 */
export async function resolveMentionTargets(
  request: DataRequest,
  {
    web3SpaceId,
    slugs,
    environment,
  }: {
    web3SpaceId: number | null | undefined;
    slugs: readonly string[];
    environment: string | null;
  },
): Promise<{ ok: true; targets: MentionTarget[] } | Failure> {
  const resolved = await resolveHandlesToPeople(request, {
    web3SpaceId,
    slugs,
    field: 'mention',
  });
  if (!resolved.ok) return resolved;
  const accounts = await Promise.all(
    resolved.people.map((row) =>
      findPersonMatrixAccount(request, { personId: row.id, environment }),
    ),
  );
  return {
    ok: true,
    targets: resolved.people.map((row, i) => ({
      name: shownName(row),
      personId: row.id,
      matrixUserId: accounts[i] ?? null,
    })),
  };
}

/** The line of ids a mention message starts with, as the app's tag step writes it. */
export const mentionLine = (matrixUserIds: readonly string[]): string =>
  matrixUserIds.join(' ');

/**
 * A message this feature wrote, taken apart: the leading line of Matrix ids and the text after it.
 * A message without that line is all text with no ids.
 */
export function splitMentionLine(body: string): {
  ids: string[];
  text: string;
} {
  const match = /^(@[^\s:]+:[^\s]+(?: @[^\s:]+:[^\s]+)*)\n\n([\s\S]*)$/.exec(
    body,
  );
  return match
    ? { ids: match[1]!.split(' '), text: match[2]! }
    : { ids: [], text: body };
}

/** The `m.mentions` content for the ids; `{}` when there are none. */
export function mentionsField(matrixUserIds: readonly string[]) {
  return mentionsContentFromUserIds([...matrixUserIds]) ?? { 'm.mentions': {} };
}

/** The same mention message on the same signal gets the same id, so a retry sends it once. */
export function mentionTransactionId(
  signalId: number,
  matrixUserIds: readonly string[],
): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([signalId, [...matrixUserIds].sort()]))
    .digest('hex');
  return `hypha.mcp.mention.${digest.slice(0, 36)}`;
}

/**
 * Add the people to a room, as the app's tag step and its composer do: the bot invites and the
 * application service accepts for them. One person failing never stops the others; a person
 * already inside counts as added. Never throws.
 */
export async function addPeopleToRoom({
  roomId,
  matrixUserIds,
  bot,
}: {
  roomId: string;
  matrixUserIds: readonly string[];
  /** The bot of the room when the caller has it; otherwise Hypha's bot is opened. */
  bot?: RoomSession | null;
}): Promise<{ added: string[]; notAdded: string[] }> {
  const added: string[] = [];
  const notAdded: string[] = [];
  if (matrixUserIds.length === 0) return { added, notAdded };
  let session = bot ?? null;
  if (!session) {
    try {
      session = (await openBotMatrix())?.session ?? null;
    } catch {
      session = null;
    }
  }
  if (!session) return { added, notAdded: [...matrixUserIds] };
  for (const matrixUserId of matrixUserIds) {
    try {
      const joined = await joinPersonToRoom({
        roomId,
        matrixUserId,
        bot: session,
      });
      (joined ? added : notAdded).push(matrixUserId);
    } catch (error) {
      console.error('[features] a mentioned person was not added', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      notAdded.push(matrixUserId);
    }
  }
  return { added, notAdded };
}
