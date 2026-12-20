import 'server-only';

import {
  actionForRequiredRoomTypeLookup,
  lookupRequiredRoomType,
  type RequiredRoomTypeLookup,
} from '../required-room-type';
import { distinctPublicRoomId } from '../public-room-id';
import { directPairAliasLocalpart } from '../direct-pair-room';
import { HYPHA_ROOM_TYPES, type HyphaRoomType } from '../room-types';
import { GROUP_ROOM_CREATOR_STATE } from '../group-room';
import { isHyphaBotMatrixIdentity } from '../matrix-member-display';
import {
  getMatrixAdditionalBotAsTokens,
  getMatrixBotAsToken,
  getMatrixBotUserId,
  getMatrixHomeserverUrl,
  matrixApplyRoomPowerLevels,
  matrixCreateAliasedRoom,
  matrixCreateRoom,
  matrixDeleteRoomAlias,
  matrixGetJoinOrInviteRoomMembers,
  matrixGetRoomType,
  matrixInviteUser,
  matrixJoinRoom,
  matrixJoinRoomAsPuppet,
  matrixResolveRoomAlias,
  matrixServerNameFromUserId,
  matrixWhoAmI,
} from './matrix-http-client';

/**
 * How the bot creates rooms and puts accounts into them. Nothing here checks who is asking:
 * server code calls it after its own checks, and the browser reaches it only through the
 * actions in `./actions`, which apply the rules in `./room-access`.
 */

/**
 * Joins each configured additional bot (`HYPHA_MATRIX_ADDITIONAL_BOT_AS_TOKENS`, #2428) into
 * `roomId` under its own identity, and returns their MXIDs so the caller can grant them PL100
 * alongside the primary bot. Temporary bridge while Prod/Preview share one Postgres DB (#2252) —
 * see `getMatrixAdditionalBotAsTokens`. Rooms are invite-only, so a plain self-join has nothing
 * to bypass join_rules with (that's only for puppet-joins via `?user_id=`) — `primaryBotToken`
 * (PL100 as room creator) must invite each additional bot before it can accept, same as
 * `joinMatrixUserToRoom` does for humans. Soft-fails per bot: one bot failing to join
 * must not stop the others or the room-creation flow.
 */
async function joinAdditionalBotsToRoom(
  roomId: string,
  primaryBotToken: string,
  homeserver: string,
): Promise<string[]> {
  const additionalBotTokens = getMatrixAdditionalBotAsTokens();
  const joinedUserIds: string[] = [];
  for (const additionalBotToken of additionalBotTokens) {
    try {
      const additionalBotUserId = await matrixWhoAmI(
        additionalBotToken,
        homeserver,
      );
      await matrixInviteUser(
        roomId,
        additionalBotUserId,
        primaryBotToken,
        homeserver,
      );
      await matrixJoinRoom(roomId, additionalBotToken, homeserver);
      joinedUserIds.push(additionalBotUserId);
    } catch (error) {
      console.warn(
        '[MatrixBot] Failed to join additional bot into room:',
        roomId,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return joinedUserIds;
}

/**
 * Create a room owned by the bot (its own AS identity), instead of the human/org-memory token
 * that used to create it. The bot is PL100 by construction as the room's creator — no
 * power-level state-event mutation and no `hypha_admin` impersonation needed to manage the room
 * afterward. Rooms are invite-only (`matrixCreateRoom`'s `private_chat` preset); membership is
 * granted via `joinMatrixUserToRoom`.
 *
 * `grantPl100ToMatrixUserId` additionally elevates one human (the signal's DB `creatorId`, or —
 * as a pragmatic fallback when that's not resolvable at call time — whoever triggered creation)
 * to PL100 alongside the bot, so they can manage the room too (e.g. edit/close a signal).
 * Any other bots configured via `HYPHA_MATRIX_ADDITIONAL_BOT_AS_TOKENS` are also joined and
 * granted PL100 (#2428) — a temporary bridge until #2252 gives Prod/Preview isolated databases.
 * Soft-fails on any Matrix error — a bot-side room-setup problem must not block the human's flow;
 * returns `null` so callers can fall back.
 */
export async function createBotOwnedRoom({
  title,
  grantPl100ToMatrixUserId,
  roomType,
}: {
  title: string;
  grantPl100ToMatrixUserId?: string;
  /** Written into `m.room.create` so the kind of room is explicit. */
  roomType?: HyphaRoomType;
}): Promise<{ roomId: string } | null> {
  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  if (!homeserver || !botToken) return null;

  const creatorUserId = grantPl100ToMatrixUserId?.trim();
  const initialState =
    roomType === HYPHA_ROOM_TYPES.group && creatorUserId
      ? [
          {
            type: GROUP_ROOM_CREATOR_STATE,
            state_key: '',
            content: { userId: creatorUserId },
          },
        ]
      : undefined;

  let roomId: string;
  try {
    roomId = await matrixCreateRoom(
      title,
      botToken,
      homeserver,
      roomType,
      initialState,
    );
  } catch (error) {
    console.warn(
      '[MatrixBot] Failed to create bot-owned room:',
      title,
      error instanceof Error ? error.message : error,
    );
    return null;
  }

  const additionalBotUserIds = await joinAdditionalBotsToRoom(
    roomId,
    botToken,
    homeserver,
  );

  // Power-level setup is best-effort — the room already exists, so a failure here must not
  // orphan it: callers retry room creation on a `null` return, which would create a duplicate,
  // never-persisted room every time. Group creator state is written in initial_state so
  // create succeeds or fails with it. A room missing that state can be archived by any member.
  try {
    await matrixApplyRoomPowerLevels(roomId, botToken, homeserver, {
      grantPl100ToUserId: creatorUserId,
      additionalPl100UserIds: additionalBotUserIds,
    });
  } catch (error) {
    console.warn(
      '[MatrixBot] Room created but power-level setup failed:',
      roomId,
      error instanceof Error ? error.message : error,
    );
  }
  return { roomId };
}

async function readRequiredRoomType(
  roomId: string,
  requiredType: HyphaRoomType,
  botToken: string,
  homeserver: string,
): Promise<RequiredRoomTypeLookup> {
  return lookupRequiredRoomType(
    () => matrixGetRoomType(roomId, botToken, homeserver),
    requiredType,
    (error) => {
      console.warn(
        '[MatrixBot] Could not read the type of the aliased shared room:',
        roomId,
        error instanceof Error ? error.message : error,
      );
    },
  );
}

/**
 * Open one shared room (`#alias:server`). The alias is looked up first so every member lands in
 * the same room. It is created only when the alias is missing. The caller is puppet-joined.
 * Soft-fails: returns null instead of throwing.
 */
export async function ensureAliasedChatRoom({
  matrixUserId,
  aliasLocalpart,
  roomName,
  memberRoomIds,
  roomType,
  requireRoomType,
}: {
  matrixUserId: string;
  aliasLocalpart: string;
  roomName: string;
  roomType: HyphaRoomType;
  /**
   * Room ids that belong to the space member channel. If the alias already
   * points at one of them, detach it and create a separate room.
   */
  memberRoomIds?: string[];
  /**
   * When set, an existing alias must already have this `m.room.create`
   * type. Used so `#hypha-public-{slug}` cannot stay bound to a member
   * room whose id is missing or different from `spaces.chat_room_id`.
   */
  requireRoomType?: HyphaRoomType;
}): Promise<{ roomId: string } | null> {
  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  const trimmedUserId = matrixUserId?.trim();
  if (!homeserver || !botToken || !trimmedUserId) return null;

  let serverName = matrixServerNameFromUserId(getMatrixBotUserId() ?? '');
  if (!serverName) {
    try {
      serverName = matrixServerNameFromUserId(
        await matrixWhoAmI(botToken, homeserver),
      );
    } catch (error) {
      console.warn(
        '[MatrixBot] Failed to resolve homeserver name for the shared room:',
        roomName,
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  }
  if (!serverName) return null;

  const alias = `#${aliasLocalpart}:${serverName}`;
  let roomId: string | null = null;
  try {
    roomId = await matrixResolveRoomAlias(alias, botToken, homeserver);
  } catch (error) {
    console.warn(
      '[MatrixBot] Failed to look up the shared room:',
      alias,
      error instanceof Error ? error.message : error,
    );
    return null;
  }

  let typeLookup: RequiredRoomTypeLookup = 'match';
  if (roomId && requireRoomType) {
    typeLookup = await readRequiredRoomType(
      roomId,
      requireRoomType,
      botToken,
      homeserver,
    );
  }
  const reuse = actionForRequiredRoomTypeLookup(
    typeLookup,
    Boolean(roomId && pointsAtMemberRoom(roomId, memberRoomIds)),
  );
  if (reuse === 'abort') {
    console.warn(
      '[MatrixBot] Could not confirm the type of the aliased shared room; leaving the alias unchanged:',
      alias,
    );
    return null;
  }
  if (reuse === 'detach' && roomId) {
    if (requireRoomType && typeLookup === 'mismatch') {
      console.warn(
        '[MatrixBot] Shared room alias is not the required room type; detaching:',
        alias,
        requireRoomType,
      );
    }
    try {
      await matrixDeleteRoomAlias(alias, botToken, homeserver);
    } catch (error) {
      console.warn(
        '[MatrixBot] Refusing to reuse the member room as a shared room:',
        alias,
        error instanceof Error ? error.message : error,
      );
      return null;
    }
    roomId = null;
  }

  if (!roomId) {
    try {
      roomId = await matrixCreateAliasedRoom(
        roomName,
        aliasLocalpart,
        botToken,
        homeserver,
        roomType,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const aliasTaken =
        message.includes('M_ROOM_IN_USE') ||
        message.toLowerCase().includes('already in use');
      if (!aliasTaken) {
        console.warn(
          '[MatrixBot] Failed to create the shared room:',
          alias,
          message,
        );
        return null;
      }
      try {
        roomId = await matrixResolveRoomAlias(alias, botToken, homeserver);
      } catch (lookupError) {
        console.warn(
          '[MatrixBot] Shared room alias is taken but could not be resolved:',
          alias,
          lookupError instanceof Error ? lookupError.message : lookupError,
        );
        return null;
      }
      if (roomId && requireRoomType) {
        const takenTypeLookup = await readRequiredRoomType(
          roomId,
          requireRoomType,
          botToken,
          homeserver,
        );
        if (takenTypeLookup === 'unknown') {
          console.warn(
            '[MatrixBot] Shared room alias is taken but its type could not be confirmed; leaving the alias unchanged:',
            alias,
          );
          return null;
        }
        if (takenTypeLookup === 'mismatch') {
          console.warn(
            '[MatrixBot] Shared room alias is taken by a room of the wrong type:',
            alias,
          );
          return null;
        }
      } else if (!roomId) {
        return null;
      }
    }
  }

  if (!roomId || pointsAtMemberRoom(roomId, memberRoomIds)) {
    if (roomId) {
      console.warn(
        '[MatrixBot] Shared room alias still points at the member room:',
        alias,
      );
    }
    return null;
  }

  const additionalBotUserIds = await joinAdditionalBotsToRoom(
    roomId,
    botToken,
    homeserver,
  );
  try {
    await matrixApplyRoomPowerLevels(roomId, botToken, homeserver, {
      additionalPl100UserIds: additionalBotUserIds,
    });
  } catch (error) {
    console.warn(
      '[MatrixBot] Shared room is open but power-level setup failed:',
      roomId,
      error instanceof Error ? error.message : error,
    );
  }

  const { joined } = await joinMatrixUserToRoom({
    roomId,
    matrixUserId: trimmedUserId,
  });
  if (!joined) return null;
  return { roomId };
}

function isMatrixUserId(value: string) {
  return value.startsWith('@') && value.includes(':');
}

/**
 * The one direct room for a pair. The alias `#hypha-dm-<env>-<hash>` is the lookup
 * key and the room's `m.room.create` type is the proof that it is a DM. The
 * create-room `name` is the other person's title or "Conversation" — Messages
 * still treats typed DMs as person chats even with that `m.room.name`. An alias
 * that points at a room without the DM type (a space or signal room that took
 * it over before types existed) is detached and a clean DM room is created.
 * Both people are puppet-joined into the room.
 */
export async function ensureDirectPairRoom({
  matrixUserId,
  otherMatrixUserId,
  title,
}: {
  matrixUserId: string;
  otherMatrixUserId: string;
  title?: string;
}): Promise<{ roomId: string } | null> {
  const self = matrixUserId?.trim() ?? '';
  const other = otherMatrixUserId?.trim() ?? '';
  if (!isMatrixUserId(self) || !isMatrixUserId(other) || self === other) {
    return null;
  }
  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  const localpart = directPairAliasLocalpart(self, other);
  if (!homeserver || !botToken || !localpart) return null;

  let resolvedBotUserId = getMatrixBotUserId()?.trim() ?? '';
  let serverName = matrixServerNameFromUserId(resolvedBotUserId);
  if (!serverName) {
    try {
      resolvedBotUserId = await matrixWhoAmI(botToken, homeserver);
      serverName = matrixServerNameFromUserId(resolvedBotUserId);
    } catch (error) {
      console.warn(
        '[MatrixBot] Failed to resolve homeserver name for the direct room:',
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  }
  if (!serverName) return null;

  const alias = `#${localpart}:${serverName}`;
  let aliasedRoomId: string | null = null;
  try {
    aliasedRoomId = await matrixResolveRoomAlias(alias, botToken, homeserver);
  } catch (error) {
    console.warn(
      '[MatrixBot] Failed to look up the direct room:',
      alias,
      error instanceof Error ? error.message : error,
    );
    return null;
  }

  let roomId: string | null = null;
  let aliasedRoomType: string | null = null;
  if (aliasedRoomId) {
    try {
      aliasedRoomType = await matrixGetRoomType(
        aliasedRoomId,
        botToken,
        homeserver,
      );
    } catch (error) {
      console.warn(
        '[MatrixBot] Could not read the type of the aliased direct room:',
        aliasedRoomId,
        error instanceof Error ? error.message : error,
      );
      // The type is unknown, so this is an error, not a "not a DM". Fail fast
      // and leave the alias where it is.
      return null;
    }
    if (aliasedRoomType === HYPHA_ROOM_TYPES.dm) {
      try {
        const members = await matrixGetJoinOrInviteRoomMembers(
          aliasedRoomId,
          botToken,
          homeserver,
        );
        const botId = resolvedBotUserId.trim().toLowerCase();
        const participants = [
          ...new Set(
            members
              .map((id) => id.trim())
              .filter((id) => {
                if (!id) return false;
                if (botId && id.toLowerCase() === botId) return false;
                return !isHyphaBotMatrixIdentity(id);
              })
              .map((id) => id.toLowerCase()),
          ),
        ];
        if (
          participants.length === 2 &&
          participants.includes(self.toLowerCase()) &&
          participants.includes(other.toLowerCase())
        ) {
          roomId = aliasedRoomId;
        }
      } catch (error) {
        console.warn(
          '[MatrixBot] Could not read members of the aliased direct room:',
          aliasedRoomId,
          error instanceof Error ? error.message : error,
        );
        // Same as a failed type lookup: leave the alias where it is.
        return null;
      }
    }
  }
  if (!roomId) {
    if (aliasedRoomId) {
      try {
        await matrixDeleteRoomAlias(alias, botToken, homeserver);
      } catch (error) {
        console.warn(
          '[MatrixBot] Failed to detach the alias from a non-DM room:',
          alias,
          error instanceof Error ? error.message : error,
        );
        return null;
      }
    }
    try {
      roomId = await matrixCreateAliasedRoom(
        title?.trim() || 'Conversation',
        localpart,
        botToken,
        homeserver,
        HYPHA_ROOM_TYPES.dm,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const aliasTaken =
        message.includes('M_ROOM_IN_USE') ||
        message.toLowerCase().includes('already in use');
      if (!aliasTaken) {
        console.warn(
          '[MatrixBot] Failed to create the direct room:',
          alias,
          message,
        );
        return null;
      }
      // Another request created it between the lookup and here.
      try {
        roomId = await matrixResolveRoomAlias(alias, botToken, homeserver);
      } catch (lookupError) {
        console.warn(
          '[MatrixBot] Direct room alias is taken but could not be resolved:',
          alias,
          lookupError instanceof Error ? lookupError.message : lookupError,
        );
        return null;
      }
    }
  }
  if (!roomId) return null;

  const joinedSelf = await joinMatrixUserToRoom({
    roomId,
    matrixUserId: self,
  });
  if (!joinedSelf.joined) return null;
  const joinedOther = await joinMatrixUserToRoom({
    roomId,
    matrixUserId: other,
  });
  if (!joinedOther.joined) {
    console.warn(
      '[MatrixBot] Direct room is open but the other person was not joined:',
      roomId,
    );
  }
  return { roomId };
}

function pointsAtMemberRoom(
  roomId: string | null,
  memberRoomIds: string[] | undefined,
): boolean {
  if (!roomId || !memberRoomIds?.length) return false;
  return memberRoomIds.some(
    (memberRoomId) => distinctPublicRoomId(roomId, memberRoomId) == null,
  );
}

/**
 * Get a real (Privy-backed) member into a room the bot owns, without that member's own client
 * ever calling `join`: the bot (PL100) invites them, then the AS puppets their accept — both
 * steps authenticated purely with the bot's own credentials (#2428 Decision 9). Works the same
 * whether the room is invite-only (new bot-owned rooms) or still open-join (legacy rooms predating
 * this change) — on an open room the invite step harmlessly no-ops/fails and the puppet-join
 * succeeds anyway via public `join_rules`. Soft-fails: never throws.
 */
export async function joinMatrixUserToRoom({
  roomId,
  matrixUserId,
}: {
  roomId: string;
  matrixUserId: string;
}): Promise<{ joined: boolean }> {
  const trimmedRoomId = roomId?.trim();
  const trimmedUserId = matrixUserId?.trim();
  if (!trimmedRoomId || !trimmedUserId) return { joined: false };

  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  if (!homeserver || !botToken) return { joined: false };

  try {
    await matrixInviteUser(trimmedRoomId, trimmedUserId, botToken, homeserver);
  } catch (error) {
    console.warn(
      '[MatrixBot] Invite skipped/failed (likely already a member), room:',
      trimmedRoomId,
      error instanceof Error ? error.message : error,
    );
  }

  // The member's own AS-puppeting namespace may not be this environment's primary bot (e.g. a
  // Prod-primary deployment puppeting a Preview-created account) — try every configured bot
  // token, not just the primary's, before giving up. Same fix as the legacy-rooms backfill
  // script's puppet-grant call (#2428, 2026-08-12) — same root cause, temporary bridge while
  // Prod/Preview share one Postgres DB (#2252). Verified working in Preview 2026-08-13.
  const puppetCandidates = [botToken, ...getMatrixAdditionalBotAsTokens()];
  for (const token of puppetCandidates) {
    try {
      await matrixJoinRoomAsPuppet(
        trimmedRoomId,
        trimmedUserId,
        token,
        homeserver,
      );
      return { joined: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        '[MatrixBot] Failed to puppet-join member into room:',
        trimmedRoomId,
        message,
      );
      if (!message.includes('M_FORBIDDEN')) return { joined: false };
    }
  }
  return { joined: false };
}
