import 'server-only';

import {
  ATTENTION_ACCOUNT_DATA_TYPE,
  emptyAttentionMap,
  parseAttentionMap,
  withMention,
  withResponse,
  type AttentionMap,
} from '../attention';
import {
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixGetAccountDataAsUser,
  matrixPutAccountDataAsUser,
} from './matrix-http-client';

/**
 * Writes the attention map (`../attention.ts`) into each person's Matrix account data, as that
 * person, with the Application Service token. Only the receiver writes here: it runs when an
 * event arrives, with no session of the people involved, and account data can be written only
 * by its owner (another user gets 403). Reads happen with the person's own session
 * (`data-access/person-matrix.ts`). Accounts outside the AS namespace cannot be written; for
 * them the update fails and is counted.
 */

type MatrixAccess = { asToken: string; homeserver: string };

function matrixAccess(): MatrixAccess | null {
  const asToken = getMatrixBotAsToken();
  const homeserver = getMatrixHomeserverUrl();
  return asToken && homeserver ? { asToken, homeserver } : null;
}

async function updateAttentionMap(
  access: MatrixAccess,
  matrixUserId: string,
  change: (map: AttentionMap) => { map: AttentionMap; changed: boolean },
): Promise<void> {
  const raw = await matrixGetAccountDataAsUser(
    matrixUserId,
    ATTENTION_ACCOUNT_DATA_TYPE,
    access.asToken,
    access.homeserver,
  );
  const current = raw === null ? emptyAttentionMap() : parseAttentionMap(raw);
  const { map, changed } = change(current);
  if (!changed) return;
  await matrixPutAccountDataAsUser(
    matrixUserId,
    ATTENTION_ACCOUNT_DATA_TYPE,
    map,
    access.asToken,
    access.homeserver,
  );
}

export type AttentionEvent = {
  roomId: string;
  eventId: string;
  senderMxid: string;
  /**
   * People a message names explicitly; empty for a reaction. The sender may be among them (#2873):
   * their own response is applied first, then the mention of this same message.
   */
  mentionedMxids: string[];
  /** `origin_server_ts` of the event, in ms. */
  ts: number;
};

export type AttentionOutcome = { handled: number; failed: number };

/**
 * A message or reaction in a signal room: the sender has responded there (their entry ends),
 * and each person the message mentions gets an entry. Never throws: each person is updated on
 * their own, and a failure is counted for the caller to log.
 */
export async function recordAttention(
  event: AttentionEvent,
  options: { now?: number } = {},
): Promise<AttentionOutcome> {
  const access = matrixAccess();
  const outcome: AttentionOutcome = { handled: 0, failed: 0 };
  if (!access) return outcome;
  const now = options.now ?? Date.now();

  const place = { roomId: event.roomId, eventId: event.eventId, ts: event.ts };
  const mentioned = new Set(event.mentionedMxids);
  // One read and one write per person. The sender's own response ends their older entry first;
  // when they also named themselves, the entry of this message stays (`withResponse` leaves an
  // entry with the same event id alone, and `withMention` adds it back in any case).
  const updates: [string, Parameters<typeof updateAttentionMap>[2]][] = [
    [
      event.senderMxid,
      (map) => {
        const responded = withResponse(map, place, now);
        if (!mentioned.has(event.senderMxid)) return responded;
        const own = withMention(responded.map, place, now);
        return { map: own.map, changed: responded.changed || own.changed };
      },
    ],
  ];
  for (const mxid of mentioned) {
    if (mxid === event.senderMxid) continue;
    updates.push([mxid, (map) => withMention(map, place, now)]);
  }

  for (const [mxid, change] of updates) {
    try {
      await updateAttentionMap(access, mxid, change);
      outcome.handled += 1;
    } catch {
      outcome.failed += 1;
    }
  }
  return outcome;
}
