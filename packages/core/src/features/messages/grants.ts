import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import type { MessageInboxContext } from '../../data-access/message-inbox';
import {
  decideSpaceAccess,
  type SpaceAccessDecision,
} from '../../access/policy';
import type { Failure } from '../../access/failure';
import type { RawChat } from './inspect';
import type { MessagesInboxKind } from './inbox';
import { mapLimited } from './map-limited';

const DECIDE_CONCURRENCY = 8;

const SPACE_OWNED: ReadonlySet<MessagesInboxKind> = new Set([
  'space',
  'space-public',
  'signal',
  'pipeline',
  'quest',
  'proposal',
  'context',
  'ecosystem',
]);

function slugKey(value: string | null | undefined): string | null {
  const slug = value?.trim().toLowerCase();
  return slug || null;
}

function spacesInEcosystem(
  inbox: MessageInboxContext,
  ecosystemSlug: string | null,
): Array<{ id: number; web3SpaceId: number | null }> {
  const key = slugKey(ecosystemSlug);
  if (!key) return [];
  return inbox.spaces.filter((space) => {
    const slug = slugKey(space.slug);
    const root = slugKey(space.rootSlug);
    return slug === key || root === key;
  });
}

/**
 * When the connected app has a space choice (`via.spaceGrants` is a list, not
 * `null`), drop space-bound Messages chats the app was not granted — the same
 * closed rule `get-signal-discussion` uses (`decideSpaceAccess` with no
 * public-data fallback). Direct and Network are not owned by a space and stay.
 *
 * Run after inspect (and listed unjoined quest rows) and before counting,
 * paging, or reading messages. A restricted caller whose room cannot be mapped
 * to a space is dropped (named `chatId` then answers `not_found`). A chosen
 * space whose access check fails closed fails the whole list.
 */
export async function filterChatsBySpaceGrants(
  chats: RawChat[],
  inbox: MessageInboxContext,
  ctx: ReadCtx,
): Promise<{ ok: true; chats: RawChat[] } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user' || caller.via?.spaceGrants == null) {
    return { ok: true, chats };
  }

  const decided = new Map<number, SpaceAccessDecision>();
  const decide = async (space: { id: number; web3SpaceId: number | null }) => {
    const cached = decided.get(space.id);
    if (cached) return cached;
    const decision = await decideSpaceAccess(space, ctx);
    decided.set(space.id, decision);
    return decision;
  };

  const spacesOf = (chat: RawChat) =>
    !SPACE_OWNED.has(chat.kind)
      ? []
      : chat.kind === 'ecosystem'
      ? spacesInEcosystem(inbox, chat.place.ecosystemSlug)
      : chat.place.spaceId == null
      ? []
      : [
          {
            id: chat.place.spaceId,
            web3SpaceId: chat.place.web3SpaceId,
          },
        ];
  // Each space once, a few at a time; the loop below then only looks the answers up.
  const spacesToDecide = new Map(
    chats.flatMap(spacesOf).map((space) => [space.id, space]),
  );
  await mapLimited([...spacesToDecide.values()], DECIDE_CONCURRENCY, decide);

  const kept: RawChat[] = [];
  for (const chat of chats) {
    if (!SPACE_OWNED.has(chat.kind)) {
      kept.push(chat);
      continue;
    }

    const spaces = spacesOf(chat);
    if (spaces.length === 0) continue;

    let allow = false;
    for (const space of spaces) {
      const decision = await decide(space);
      if (decision.outcome === 'none') {
        if (decision.failure.code === 'access_check_failed') {
          return decision.failure;
        }
        continue;
      }
      allow = true;
    }
    if (allow) kept.push(chat);
  }
  return { ok: true, chats: kept };
}
