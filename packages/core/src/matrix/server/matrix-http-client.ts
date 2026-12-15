import 'server-only';

import {
  resolveUserMatrixAccessTokenForOrgMemory,
  resolveUserMatrixIdentityForOrgMemory,
} from '../../governance/server/resolve-user-matrix-access-token-for-org-memory';

/** Rejects non-HTTPS homeserver URLs, except localhost/127.0.0.1 for local dev against a
 * plain-HTTP Dendrite instance (#2428 review) — every request here carries a bearer token. */
export function getMatrixHomeserverUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_MATRIX_HOMESERVER_URL?.trim();
  if (!raw) return null;
  const trimmed = raw.replace(/\/?$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    console.warn(
      '[MatrixBot] NEXT_PUBLIC_MATRIX_HOMESERVER_URL is not a valid URL',
    );
    return null;
  }
  const isLocalDev =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !isLocalDev) {
    console.warn(
      '[MatrixBot] NEXT_PUBLIC_MATRIX_HOMESERVER_URL must use https: outside local dev',
    );
    return null;
  }
  return trimmed;
}

/** User session Matrix token for sending chat as the member (not the org-memory bot). */
export async function resolveUserMatrixAccessTokenForSend(
  authToken?: string,
  requestUrlForSessionMatrix?: string,
): Promise<string | null> {
  const sessionAuth = authToken?.trim();
  const sessionReqUrl = requestUrlForSessionMatrix?.trim();
  if (!sessionAuth || !sessionReqUrl) return null;
  return resolveUserMatrixAccessTokenForOrgMemory(sessionAuth, sessionReqUrl);
}

/** Same as `resolveUserMatrixAccessTokenForSend`, but also returns the sender's own MXID
 * (needed to puppet-join them into invite-only rooms via the bot's AS token, #2428). */
export async function resolveUserMatrixIdentityForSend(
  authToken?: string,
  requestUrlForSessionMatrix?: string,
): Promise<{ accessToken: string; matrixUserId: string } | null> {
  const sessionAuth = authToken?.trim();
  const sessionReqUrl = requestUrlForSessionMatrix?.trim();
  if (!sessionAuth || !sessionReqUrl) return null;
  return resolveUserMatrixIdentityForOrgMemory(sessionAuth, sessionReqUrl);
}

const MATRIX_HTTP_TIMEOUT_MS = 10_000;

/** All Matrix HTTP calls in this file go through this — bounds worst-case latency when the
 * homeserver stalls, instead of hanging the request thread indefinitely (#2428 review).
 * `redirect: 'error'` refuses to follow any redirect, so a bearer token can never leak to a
 * host other than the one we explicitly configured (#2428 review). */
function matrixFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(MATRIX_HTTP_TIMEOUT_MS),
    redirect: 'error',
  });
}

async function readMatrixJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      text.trim().slice(0, 240) ||
        `Matrix request failed with status ${res.status}`,
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('Matrix returned a non-JSON response');
  }
}

/** Permanent Application Service credential for the org bot (never expires by login/logout). */
export function getMatrixBotAsToken(): string | null {
  const raw = process.env.HYPHA_MATRIX_BOT_AS_TOKEN?.trim();
  return raw || null;
}

/** Bot's Matrix user id (e.g. `@hypha_bot:matrix.test`) — public, not a secret. */
export function getMatrixBotUserId(): string | null {
  const raw = process.env.NEXT_PUBLIC_MATRIX_BOT_USER_ID?.trim();
  return raw || null;
}

/**
 * AS tokens for bots *other than* this environment's own — e.g. the Prod bot's token when
 * running in Preview, or vice versa. Temporary bridge while Prod/Preview share one Postgres DB
 * (#2252 will remove the need for this): a Space/Signal created in one environment is a real row
 * the other environment's UI can also load, so both bots need PL100 in every room until the DBs
 * are actually isolated. Comma-separated; each entry is a full AS token, not just an MXID, since
 * joining a room requires authenticating as that bot (#2428).
 */
export function getMatrixAdditionalBotAsTokens(): string[] {
  const raw = process.env.HYPHA_MATRIX_ADDITIONAL_BOT_AS_TOKENS?.trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
}

export async function matrixInviteUser(
  roomId: string,
  userId: string,
  accessToken: string,
  homeserver: string,
): Promise<void> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/invite`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ user_id: userId }),
    },
  );
  await readMatrixJson<Record<string, never>>(res);
}

export async function matrixKickUser(
  roomId: string,
  userId: string,
  accessToken: string,
  homeserver: string,
): Promise<void> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/kick`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ user_id: userId }),
    },
  );
  await readMatrixJson<Record<string, never>>(res);
}

export async function matrixJoinRoom(
  roomIdOrAlias: string,
  accessToken: string,
  homeserver: string,
): Promise<string> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/join/${encodeURIComponent(roomIdOrAlias)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    },
  );
  const data = await readMatrixJson<{ room_id?: string }>(res);
  return data.room_id?.trim() || roomIdOrAlias.trim();
}

/**
 * Join `roomId` as `puppetUserId` using the AS's own `as_token` — no login, no accept step
 * from that user. Only works for MXIDs matching the AS's registered namespace (#2428 Decision 9).
 */
export async function matrixJoinRoomAsPuppet(
  roomId: string,
  puppetUserId: string,
  asToken: string,
  homeserver: string,
): Promise<void> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/join/${encodeURIComponent(
      roomId,
    )}?user_id=${encodeURIComponent(puppetUserId)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${asToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    },
  );
  await readMatrixJson<{ room_id?: string }>(res);
}

/** Resolves the MXID that owns `accessToken` — used to identify an additional bot's own user id
 * from just its AS token (#2428), so callers only need to configure one token list. */
export async function matrixWhoAmI(
  accessToken: string,
  homeserver: string,
): Promise<string> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/account/whoami`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const data = await readMatrixJson<{ user_id?: string }>(res);
  const userId = data.user_id?.trim();
  if (!userId) {
    throw new Error('Matrix whoami returned no user_id');
  }
  return userId;
}

export async function matrixGetPowerLevels(
  roomId: string,
  accessToken: string,
  homeserver: string,
): Promise<{
  users?: Record<string, number>;
  users_default?: number;
  events?: Record<string, number>;
  state_default?: number;
  [key: string]: unknown;
}> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/state/m.room.power_levels/`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  return readMatrixJson(res);
}

/** `type` of `m.room.create`, or null when the room was created without one. */
export async function matrixGetRoomType(
  roomId: string,
  accessToken: string,
  homeserver: string,
): Promise<string | null> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/state/m.room.create/`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const content = await readMatrixJson<{ type?: unknown }>(res);
  return typeof content.type === 'string' && content.type.trim()
    ? content.type.trim()
    : null;
}

export type MatrixStateEvent = {
  type?: string;
  state_key?: string;
  sender?: string;
  content?: Record<string, unknown>;
};

/** All current state of a room, with who sent each event. */
export async function matrixGetRoomState(
  roomId: string,
  accessToken: string,
  homeserver: string,
): Promise<MatrixStateEvent[]> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  return readMatrixJson<MatrixStateEvent[]>(res);
}

const MATRIX_GROUP_CALL_EVENT_TYPE = 'org.matrix.msc3401.call';
const MATRIX_GROUP_CALL_MEMBER_EVENT_TYPE = 'org.matrix.msc3401.call.member';
const MATRIX_LEGACY_CALL_MEMBER_EVENT_TYPE = 'm.call.member';

/**
 * Single read-modify-write against `m.room.power_levels`: opens group-call state event types to
 * all members (PL0) and, if given, grants `grantPl100ToUserId` PL100 — in one GET/PUT cycle
 * instead of two sequential ones, so the second write can't silently drop a concurrent change
 * made to the same state event between them (#2428 review). Run by the bot right after room
 * creation, since the bot (not the human) is now the room creator holding PL to edit
 * power_levels.
 */
export async function matrixApplyRoomPowerLevels(
  roomId: string,
  accessToken: string,
  homeserver: string,
  options: {
    grantPl100ToUserId?: string;
    additionalPl100UserIds?: string[];
  } = {},
): Promise<void> {
  const current = await matrixGetPowerLevels(roomId, accessToken, homeserver);
  const events = {
    ...current.events,
    [MATRIX_GROUP_CALL_EVENT_TYPE]: 0,
    [MATRIX_GROUP_CALL_MEMBER_EVENT_TYPE]: 0,
    [MATRIX_LEGACY_CALL_MEMBER_EVENT_TYPE]: 0,
  };
  const targetUserId = options.grantPl100ToUserId?.trim();
  const additionalTargetUserIds = (options.additionalPl100UserIds ?? [])
    .map((id) => id.trim())
    .filter(Boolean);
  const users = { ...current.users };
  if (targetUserId) {
    users[targetUserId] = 100;
  }
  for (const additionalUserId of additionalTargetUserIds) {
    users[additionalUserId] = 100;
  }
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/state/m.room.power_levels/`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...current, events, users }),
    },
  );
  await readMatrixJson<Record<string, never>>(res);
}

export async function matrixCreateRoom(
  name: string,
  accessToken: string,
  homeserver: string,
  roomType?: string,
  initialState?: Array<{
    type: string;
    state_key?: string;
    content: Record<string, unknown>;
  }>,
): Promise<string> {
  const res = await matrixFetch(`${homeserver}/_matrix/client/v3/createRoom`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: name.trim().slice(0, 120) || 'Conversation',
      preset: 'private_chat',
      visibility: 'private',
      ...(roomType ? { creation_content: { type: roomType } } : {}),
      ...(initialState?.length ? { initial_state: initialState } : {}),
    }),
  });
  const data = await readMatrixJson<{ room_id?: string }>(res);
  const roomId = data.room_id?.trim();
  if (!roomId) {
    throw new Error('Matrix createRoom returned no room_id');
  }
  return roomId;
}

/** Stable alias localpart for the single network-wide room. */
export const NETWORK_ROOM_ALIAS_LOCALPART = 'hypha-network';

/** Prefix for per-ecosystem rooms (`hypha-ecosystem-{rootSlug}`). */
export const ECOSYSTEM_ROOM_ALIAS_PREFIX = 'hypha-ecosystem';

/** Prefix for per-space public rooms (`hypha-public-{spaceSlug}`). */
export const PUBLIC_ROOM_ALIAS_PREFIX = 'hypha-public';

function isAliasLocalpartChar(char: string): boolean {
  return (
    (char >= 'a' && char <= 'z') ||
    (char >= '0' && char <= '9') ||
    char === '.' ||
    char === '_' ||
    char === '=' ||
    char === '-'
  );
}

/**
 * Matrix room alias localparts: lowercase ascii, hyphen-safe.
 * Character scan instead of a regex so long hyphen runs cannot stall.
 */
export function matrixAliasLocalpart(prefix: string, slug: string): string {
  let body = '';
  for (const char of slug.trim().toLowerCase()) {
    body += isAliasLocalpartChar(char) ? char : '-';
  }
  let start = 0;
  let end = body.length;
  while (start < end && body[start] === '-') start += 1;
  while (end > start && body[end - 1] === '-') end -= 1;
  const safe = body.slice(start, end).slice(0, 180);
  return safe ? `${prefix}-${safe}` : prefix;
}

/** Server name from a Matrix user id (`@user:server` → `server`). */
export function matrixServerNameFromUserId(userId: string): string | null {
  const trimmed = userId.trim();
  const colon = trimmed.lastIndexOf(':');
  if (!trimmed.startsWith('@') || colon <= 1 || colon === trimmed.length - 1) {
    return null;
  }
  return trimmed.slice(colon + 1);
}

/** Directory lookup. A missing alias returns null; other failures throw. */
export async function matrixResolveRoomAlias(
  roomAlias: string,
  accessToken: string,
  homeserver: string,
): Promise<string | null> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/directory/room/${encodeURIComponent(
      roomAlias,
    )}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (res.status === 404) {
    await res.text().catch(() => '');
    return null;
  }
  const data = await readMatrixJson<{ room_id?: string }>(res);
  return data.room_id?.trim() || null;
}

/** Point a directory alias at an existing room so both people resolve the same one. */
export async function matrixPublishRoomAlias(
  roomAlias: string,
  roomId: string,
  accessToken: string,
  homeserver: string,
): Promise<void> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/directory/room/${encodeURIComponent(
      roomAlias,
    )}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ room_id: roomId }),
    },
  );
  await readMatrixJson<Record<string, never>>(res);
}

/** Remove a directory alias so it can be published on a different room. */
export async function matrixDeleteRoomAlias(
  roomAlias: string,
  accessToken: string,
  homeserver: string,
): Promise<void> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/directory/room/${encodeURIComponent(
      roomAlias,
    )}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  await readMatrixJson<Record<string, never>>(res);
}

/**
 * Create a private room and publish a single alias (`#localpart:server`).
 * Space rooms keep using `matrixCreateRoom`, which does not set an alias.
 */
export async function matrixCreateAliasedRoom(
  name: string,
  roomAliasName: string,
  accessToken: string,
  homeserver: string,
  roomType?: string,
): Promise<string> {
  const res = await matrixFetch(`${homeserver}/_matrix/client/v3/createRoom`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: name.trim().slice(0, 120) || 'Conversation',
      preset: 'private_chat',
      visibility: 'private',
      room_alias_name: roomAliasName,
      ...(roomType ? { creation_content: { type: roomType } } : {}),
    }),
  });
  const data = await readMatrixJson<{ room_id?: string }>(res);
  const roomId = data.room_id?.trim();
  if (!roomId) {
    throw new Error('Matrix createRoom returned no room_id');
  }
  return roomId;
}

/**
 * Read a room's recent timeline backwards (`dir=b`). Used by the notification reconciler
 * (#2483) as a bounded backstop for events that bypassed the AS endpoint — walk the last
 * `limit` messages of a room and dispatch any not already in `notification_processed_events`.
 * Not a full backfill: the caller bounds it by time.
 */
export async function matrixListRoomMessages(
  roomId: string,
  accessToken: string,
  homeserver: string,
  options: { limit?: number; from?: string } = {},
): Promise<{ chunk: unknown[]; start?: string; end?: string }> {
  const params = new URLSearchParams({
    dir: 'b',
    limit: String(Math.max(1, Math.min(1000, options.limit ?? 100))),
  });
  if (options.from) params.set('from', options.from);
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/messages?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const data = await readMatrixJson<{
    chunk?: unknown[];
    start?: string;
    end?: string;
  }>(res);
  return {
    chunk: Array.isArray(data.chunk) ? data.chunk : [],
    start: data.start,
    end: data.end,
  };
}

/**
 * Joined member MXIDs for a room, per Matrix's own membership state — the authoritative "who's
 * actually in this room" (#2470 D21: the Hypha `memberships` DB table this used to be resolved
 * against is effectively dead — 2 rows total in prod, none since 2025-03-03 — nothing in this
 * repo writes to it. Matrix room membership is live, always in sync with what actually happened
 * in the room, and directly what "who should be notified about this room's messages" means).
 */
export async function matrixGetJoinedRoomMembers(
  roomId: string,
  accessToken: string,
  homeserver: string,
): Promise<string[]> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/joined_members`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const data = await readMatrixJson<{ joined?: Record<string, unknown> }>(res);
  return Object.keys(data.joined ?? {});
}

/**
 * Joined and invited member MXIDs. A private message's recipient is often still
 * `invite` when the first message arrives — `joined_members` would miss them.
 */
export async function matrixGetJoinOrInviteRoomMembers(
  roomId: string,
  accessToken: string,
  homeserver: string,
): Promise<string[]> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/members`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const data = await readMatrixJson<{
    chunk?: Array<{
      state_key?: string;
      content?: { membership?: string };
    }>;
  }>(res);
  const ids = new Set<string>();
  for (const event of data.chunk ?? []) {
    const membership = event.content?.membership;
    if (membership !== 'join' && membership !== 'invite') continue;
    const id = event.state_key?.trim();
    if (id) ids.add(id);
  }
  return [...ids];
}

export async function matrixGetStateEvent<T = Record<string, unknown>>(
  roomId: string,
  eventType: string,
  stateKey: string,
  accessToken: string,
  homeserver: string,
): Promise<T | null> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/state/${encodeURIComponent(eventType)}/${encodeURIComponent(stateKey)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (res.status === 404) return null;
  return readMatrixJson<T>(res);
}

export async function matrixSendStateEvent(
  roomId: string,
  eventType: string,
  stateKey: string,
  content: Record<string, unknown>,
  accessToken: string,
  homeserver: string,
): Promise<void> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/state/${encodeURIComponent(eventType)}/${encodeURIComponent(stateKey)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(content),
    },
  );
  await readMatrixJson<Record<string, unknown>>(res);
}

export async function matrixSendTextMessage(
  roomId: string,
  message: string,
  accessToken: string,
  homeserver: string,
  extraContent?: Record<string, string>,
  txnId?: string,
): Promise<string> {
  const transactionId =
    txnId?.trim() ||
    `hypha.${Date.now()}.${Math.random().toString(36).slice(2, 10)}`;
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/send/m.room.message/${encodeURIComponent(transactionId)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        msgtype: 'm.text',
        body: message,
        ...(extraContent ?? {}),
      }),
    },
  );
  const data = await readMatrixJson<{ event_id?: string }>(res);
  const eventId = data.event_id?.trim();
  if (!eventId) {
    throw new Error('Matrix send returned no event_id');
  }
  return eventId;
}

/**
 * Advertise Matrix typing (`m.typing`) for a user in a room.
 * Soft-fails — ephemeral UX must never break sends or agent replies.
 *
 * Spec: `PUT /_matrix/client/v3/rooms/{roomId}/typing/{userId}`
 */
export async function matrixSendTyping(
  roomId: string,
  userId: string,
  typing: boolean,
  accessToken: string,
  homeserver: string,
  timeoutMs = 30_000,
): Promise<void> {
  try {
    const res = await matrixFetch(
      `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
        roomId,
      )}/typing/${encodeURIComponent(userId)}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          typing
            ? { typing: true, timeout: Math.max(0, timeoutMs) }
            : { typing: false },
        ),
      },
    );
    await readMatrixJson<Record<string, never>>(res);
  } catch (error) {
    console.warn(
      '[Matrix] Failed to update typing:',
      roomId,
      error instanceof Error ? error.message : error,
    );
  }
}

export async function matrixRedactEvent(
  roomId: string,
  eventId: string,
  accessToken: string,
  homeserver: string,
  txnId?: string,
): Promise<void> {
  const transactionId =
    txnId?.trim() ||
    `hypha.redact.${Date.now()}.${Math.random().toString(36).slice(2, 10)}`;
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/redact/${encodeURIComponent(eventId)}/${encodeURIComponent(
      transactionId,
    )}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reason: 'AI signal description is signed by the agent that wrote it.',
      }),
    },
  );
  await readMatrixJson<{ event_id?: string }>(res);
}

/**
 * A user's own account data of one type, read as that user through the Application Service
 * (`?user_id=`, only for accounts in the AS namespace). `null` when the user has none of that type.
 */
export async function matrixGetAccountDataAsUser(
  userId: string,
  type: string,
  asToken: string,
  homeserver: string,
): Promise<unknown | null> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/user/${encodeURIComponent(
      userId,
    )}/account_data/${encodeURIComponent(type)}?user_id=${encodeURIComponent(
      userId,
    )}`,
    { headers: { Authorization: `Bearer ${asToken}` } },
  );
  if (res.status === 404) {
    await res.text();
    return null;
  }
  return readMatrixJson<unknown>(res);
}

/** Replace a user's own account data of one type, written as that user through the AS. */
export async function matrixPutAccountDataAsUser(
  userId: string,
  type: string,
  content: Record<string, unknown>,
  asToken: string,
  homeserver: string,
): Promise<void> {
  const res = await matrixFetch(
    `${homeserver}/_matrix/client/v3/user/${encodeURIComponent(
      userId,
    )}/account_data/${encodeURIComponent(type)}?user_id=${encodeURIComponent(
      userId,
    )}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${asToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(content),
    },
  );
  await readMatrixJson<Record<string, never>>(res);
}
