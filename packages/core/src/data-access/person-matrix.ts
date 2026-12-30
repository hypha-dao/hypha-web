import 'server-only';

import { decryptMatrixToken } from '../common/server/decrypt-matrix-token';
import {
  getMatrixAdditionalBotAsTokens,
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
} from '../matrix/server/matrix-http-client';
import {
  MatrixRequestError,
  createRoomSession,
  type RoomSession,
  type SyncedRoom,
} from '../matrix/server/room-session';
import {
  ATTENTION_ACCOUNT_DATA_TYPE,
  attentionEntries,
  emptyAttentionMap,
  parseAttentionMap,
} from '../matrix/attention';
import { findPersonMatrixLinks } from './signal-discussions';
import type { DiscussionReason } from '../access/failure';
import type { DataRequest } from './types';

export { MatrixRequestError };
export type { RoomSession, SyncedRoom };

/** Why no session of the person's own can be opened: the fixed words of the audit line. */
export type NotLinkedWhy = Extract<
  DiscussionReason,
  | 'no_account'
  | 'wrong_environment'
  | 'environment_unknown'
  | 'token_unreadable'
  | 'session_failed'
  | 'identity_mismatch'
>;

/**
 * The seam through which a feature reaches Matrix (#2610 batch 3): as the person, with their own
 * stored token, or as Hypha's bot for a read-only preview and for the join before a comment. A
 * feature decides access before it uses either; nothing here checks a space.
 */
export type PersonMatrix = {
  /** Every Matrix account linked to the person, in all environments. */
  matrixUserIds: string[];
  /**
   * The person's own session, when the link of this environment has a token the homeserver accepts
   * for exactly that account. `not_linked`: no usable link, and `why` says which of the fixed
   * causes (never an id). The token is never renewed here: the app does that.
   */
  session:
    | { kind: 'ok'; matrixUserId: string; session: RoomSession }
    | { kind: 'not_linked'; why: NotLinkedWhy };
};

/**
 * Open the person's Matrix identity. The lookup is by person id: `matrix_user_links` is keyed by
 * `people.sub`, which the domain `Person` never carries, so a caller must not pass it (#2809).
 * Throws when Matrix or the database cannot answer.
 */
export async function openPersonMatrix(
  request: DataRequest,
  { personId, environment }: { personId: number; environment: string | null },
): Promise<PersonMatrix> {
  const notLinked = (
    matrixUserIds: string[],
    why: NotLinkedWhy,
  ): PersonMatrix => ({
    matrixUserIds,
    session: { kind: 'not_linked', why },
  });

  const links = await findPersonMatrixLinks(request, { personId });
  const matrixUserIds = [...new Set(links.map((l) => l.matrixUserId))];
  // No known environment (the host maps to none): no link can ever match.
  if (environment === null)
    return notLinked(matrixUserIds, 'environment_unknown');
  if (links.length === 0) return notLinked(matrixUserIds, 'no_account');
  const link = links.find((l) => l.environment === environment);
  if (!link) return notLinked(matrixUserIds, 'wrong_environment');
  const homeserver = getMatrixHomeserverUrl();
  if (!homeserver) throw new MatrixRequestError(0, null);

  let accessToken: string;
  try {
    accessToken = decryptMatrixToken(link.encryptedAccessToken).trim();
  } catch {
    return notLinked(matrixUserIds, 'token_unreadable');
  }
  if (!accessToken) return notLinked(matrixUserIds, 'token_unreadable');

  const session = createRoomSession({ homeserver, accessToken });
  try {
    // The token must belong to the linked account; any other answer is not this person.
    if ((await session.whoAmI()) !== link.matrixUserId) {
      console.error('[person-matrix] token and link name different accounts');
      return notLinked(matrixUserIds, 'identity_mismatch');
    }
  } catch (error) {
    if (
      error instanceof MatrixRequestError &&
      (error.status === 401 || error.status === 403)
    ) {
      return notLinked(matrixUserIds, 'session_failed');
    }
    throw error;
  }
  return {
    matrixUserIds,
    session: { kind: 'ok', matrixUserId: link.matrixUserId, session },
  };
}

/** Hypha's bot, for previews and joins; null when it is not configured. */
export async function openBotMatrix(): Promise<{
  matrixUserId: string;
  session: RoomSession;
} | null> {
  const homeserver = getMatrixHomeserverUrl();
  const accessToken = getMatrixBotAsToken();
  if (!homeserver || !accessToken) return null;
  const session = createRoomSession({ homeserver, accessToken });
  return { matrixUserId: await session.whoAmI(), session };
}

/** Call events every member may send, as in the app's rooms (`matrixApplyRoomPowerLevels`). */
const CALL_EVENT_TYPES = [
  'org.matrix.msc3401.call',
  'org.matrix.msc3401.call.member',
  'm.call.member',
];

/**
 * Create a signal's discussion room (#2610 batch 4a) as the app's bot does: private, invite-only
 * and of the given type, with nobody but Hypha's bot in it. Null when no bot is configured. The
 * caller links it to the signal and then calls `finishBotRoom`.
 */
export async function createBotRoom({
  title,
  type,
}: {
  title: string;
  type: string;
}): Promise<{ roomId: string; bot: RoomSession } | null> {
  const bot = await openBotMatrix();
  if (!bot) return null;
  const roomId = await bot.session.createRoom({ name: title, type });
  return { roomId, bot: bot.session };
}

/**
 * What the app's bot does to a room after creating it: the other environments' bots are invited
 * and joined, calls are open to every member, and `admin` (the signal's creator) and those bots
 * get full rights. No person is invited. Best effort, as in the app: never throws.
 */
export async function finishBotRoom({
  roomId,
  bot,
  admin,
}: {
  roomId: string;
  bot: RoomSession;
  admin: string | null;
}): Promise<void> {
  const homeserver = getMatrixHomeserverUrl();
  if (!homeserver) return;
  const joinOne = async (accessToken: string): Promise<string | null> => {
    try {
      const other = createRoomSession({ homeserver, accessToken });
      const id = await other.whoAmI();
      await bot.invite(roomId, id);
      await other.join(roomId);
      return id;
    } catch (error) {
      console.error('[person-matrix] another bot could not join the room', {
        status: error instanceof MatrixRequestError ? error.status : null,
      });
      return null;
    }
  };
  const otherBots = await Promise.all(
    getMatrixAdditionalBotAsTokens().map(joinOne),
  );
  try {
    const current = await bot.powerLevels(roomId);
    const users = {
      ...((current.users as Record<string, number> | undefined) ?? {}),
    };
    for (const id of [admin, ...otherBots]) {
      if (id) users[id] = 100;
    }
    const events = {
      ...((current.events as Record<string, number> | undefined) ?? {}),
    };
    for (const eventType of CALL_EVENT_TYPES) events[eventType] = 0;
    await bot.setPowerLevels(roomId, { ...current, users, events });
  } catch (error) {
    console.error('[person-matrix] room rights could not be set', {
      status: error instanceof MatrixRequestError ? error.status : null,
    });
  }
}

/**
 * Add a person to a room the bot is in, as opening the discussion in the app does: the bot invites
 * them and the application service accepts for them. Returns false when no bot may act for that
 * account. The caller has checked the person and the room.
 */
export async function joinPersonToRoom({
  roomId,
  matrixUserId,
  bot,
}: {
  roomId: string;
  matrixUserId: string;
  bot: RoomSession;
}): Promise<boolean> {
  const homeserver = getMatrixHomeserverUrl();
  if (!homeserver) return false;
  try {
    await bot.invite(roomId, matrixUserId);
  } catch (error) {
    // A refusal is usually "already invited": the join decides. Anything else (no answer, a rate
    // limit, a server error) says nothing about the person and is passed on.
    if (
      !(error instanceof MatrixRequestError) ||
      error.status === 0 ||
      error.status === 429 ||
      error.status >= 500
    ) {
      throw error;
    }
  }
  const candidates = [
    bot,
    // The account's namespace may belong to another environment's bot (as in the app's own join).
    ...getMatrixAdditionalBotAsTokens().map((accessToken) =>
      createRoomSession({ homeserver, accessToken }),
    ),
  ];
  for (const candidate of candidates) {
    try {
      await candidate.joinAs(roomId, matrixUserId);
      return true;
    } catch (error) {
      if (!(error instanceof MatrixRequestError) || error.status !== 403) {
        throw error;
      }
    }
  }
  return false;
}

/** The person's unanswered chat mentions, or why they could not be read (#2864). */
export type PersonAttention =
  | { ok: true; mentions: { roomId: string; ts: number }[] }
  | { ok: false; why: NotLinkedWhy | 'matrix_unavailable' };

/**
 * The person's unanswered chat mentions (#2864): the attention map in their own Matrix account
 * data, read with their own session (the read belongs to the person asking; the Application
 * Service only writes the map, in the receiver, where no session of theirs exists). When they
 * cannot be read, the result says why (no usable session of theirs in this environment, or Matrix
 * not answering), so a caller can rank without mentions or refuse a filter that depends on them.
 * A database failure throws.
 */
export async function readPersonAttention(
  request: DataRequest,
  { personId, environment }: { personId: number; environment: string | null },
  options: { now?: number } = {},
): Promise<PersonAttention> {
  try {
    const person = await openPersonMatrix(request, { personId, environment });
    if (person.session.kind !== 'ok') {
      return { ok: false, why: person.session.why };
    }
    const raw = await person.session.session.accountData(
      person.session.matrixUserId,
      ATTENTION_ACCOUNT_DATA_TYPE,
    );
    const map = raw === null ? emptyAttentionMap() : parseAttentionMap(raw);
    return {
      ok: true,
      mentions: attentionEntries(map, options.now ?? Date.now()),
    };
  } catch (error) {
    if (!(error instanceof MatrixRequestError)) throw error;
    console.warn('[person-matrix] attention map could not be read', {
      status: error.status,
    });
    return { ok: false, why: 'matrix_unavailable' };
  }
}
