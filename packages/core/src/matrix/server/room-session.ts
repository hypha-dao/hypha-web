import 'server-only';

/**
 * Matrix requests for one access token, with typed errors: the HTTP layer of the discussion tools
 * (#2610 batch 3). Nothing here logs; a token, a Matrix id and message text never leave through an
 * error (`MatrixRequestError` carries the status and the error code only).
 */

const REQUEST_TIMEOUT_MS = 5_000;

export class MatrixRequestError extends Error {
  constructor(
    /** HTTP status; 0 when no answer came (timeout, network). */
    readonly status: number,
    readonly errcode: string | null,
    readonly retryAfterMs: number | null = null,
  ) {
    super('Matrix request failed');
    this.name = 'MatrixRequestError';
  }
}

export type MatrixMembership = 'join' | 'invite' | 'leave' | 'ban' | 'knock';

export type JoinedMember = {
  userId: string;
  displayName: string | null;
};

/** What one `/sync` answer says about a joined room. */
export type SyncedRoom = {
  /** State event contents by type, only those with an empty state key. */
  state: ReadonlyMap<string, Record<string, unknown>>;
  /** Up to five other members (`m.heroes`); empty when the homeserver leaves them out. */
  heroes: string[];
  /** Bots included; null when the homeserver leaves the count out. */
  joinedCount: number | null;
  invitedCount: number | null;
  /** The latest `m.room.message` events, newest first. */
  messages: unknown[];
  /** The homeserver says older messages exist than those in `messages`. */
  limited: boolean;
};

export type RoomSession = {
  whoAmI(): Promise<string>;
  /** The session owner's own account data of one type; `null` when they have none (#2864). */
  accountData(matrixUserId: string, type: string): Promise<unknown | null>;
  /** Rooms this account has joined; the homeserver's order. */
  joinedRooms(): Promise<string[]>;
  /**
   * State of the given types and the latest messages of every joined room, in one request. Always a
   * complete sync, never one that continues from a token: a continued sync tells the homeserver
   * that the to-device messages before the token arrived, and it deletes them, although the
   * person's app shares this device and may not have them yet. A room can be missing from the
   * answer.
   */
  syncRooms(options: {
    stateTypes: readonly string[];
    messagesPerRoom: number;
    timeoutMs: number;
  }): Promise<Map<string, SyncedRoom>>;
  /** Joined accounts of the room; empty when the session cannot see them. */
  joinedMembers(roomId: string): Promise<JoinedMember[]>;
  /** One state event; `null` when it is absent or not visible. */
  state(
    roomId: string,
    type: string,
    key?: string,
  ): Promise<Record<string, unknown> | null>;
  /** The account's membership of the room; null when the room has none for it. */
  membership(
    roomId: string,
    matrixUserId: string,
  ): Promise<MatrixMembership | null>;
  /** `type` of `m.room.create`; null for a room created without one. */
  roomType(roomId: string): Promise<string | null>;
  /** One page of room messages, newest first; only those of `senders` when given. */
  messages(
    roomId: string,
    options: { limit: number; from?: string; senders?: string[] },
  ): Promise<{ chunk: unknown[]; end: string | null }>;
  /** One event; null when it does not exist or is not visible. */
  event(roomId: string, eventId: string): Promise<unknown | null>;
  send(
    roomId: string,
    txnId: string,
    content: Record<string, unknown>,
  ): Promise<string>;
  invite(roomId: string, matrixUserId: string): Promise<void>;
  /** Join as an account of the application service's namespace (bot tokens only). */
  joinAs(roomId: string, matrixUserId: string): Promise<void>;
  /**
   * A private, invite-only room of the given type (`m.room.create` `type`), created by the
   * session's own account, which becomes its admin (#2610 batch 4a). Nobody else is invited.
   */
  createRoom(options: { name: string; type: string }): Promise<string>;
  /** Join a room as the session's own account (it must be invited, or the room open). */
  join(roomId: string): Promise<void>;
  /** Leave a room as the session's own account. */
  leave(roomId: string): Promise<void>;
  /** Content of `m.room.power_levels`. */
  powerLevels(roomId: string): Promise<Record<string, unknown>>;
  setPowerLevels(
    roomId: string,
    content: Record<string, unknown>,
  ): Promise<void>;
};

const MEMBERSHIPS = new Set(['join', 'invite', 'leave', 'ban', 'knock']);

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : null;

function syncedRoom(value: unknown): SyncedRoom {
  const room = record(value);
  const summary = record(room?.summary);
  const timeline = record(room?.timeline);
  const state = new Map<string, Record<string, unknown>>();
  for (const item of list(record(room?.state)?.events)) {
    const event = record(item);
    const content = record(event?.content);
    if (typeof event?.type === 'string' && event.state_key === '' && content) {
      state.set(event.type, content);
    }
  }
  return {
    state,
    heroes: list(summary?.['m.heroes']).filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    ),
    joinedCount: count(summary?.['m.joined_member_count']),
    invitedCount: count(summary?.['m.invited_member_count']),
    // The timeline of a sync is oldest first.
    messages: list(timeline?.events)
      .filter((event) => record(event)?.type === 'm.room.message')
      .reverse(),
    limited: timeline?.limited === true,
  };
}

export function createRoomSession({
  homeserver,
  accessToken,
  fetchImpl = fetch,
}: {
  homeserver: string;
  accessToken: string;
  /** Test seam. */
  fetchImpl?: typeof fetch;
}): RoomSession {
  async function request<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    {
      query,
      body,
      timeoutMs = REQUEST_TIMEOUT_MS,
    }: { query?: URLSearchParams; body?: unknown; timeoutMs?: number } = {},
  ): Promise<T> {
    const search = query ? `?${query.toString()}` : '';
    let status: number;
    let text: string;
    try {
      const res = await fetchImpl(
        `${homeserver}/_matrix/client/v3${path}${search}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(body !== undefined
              ? { 'Content-Type': 'application/json' }
              : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(timeoutMs),
          // The bearer token must never follow a redirect to another host.
          redirect: 'error',
        },
      );
      status = res.status;
      text = await res.text();
    } catch {
      throw new MatrixRequestError(0, null);
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Not JSON: handled below.
    }
    const record =
      parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : null;
    if (status < 200 || status >= 300) {
      throw new MatrixRequestError(
        status,
        typeof record?.errcode === 'string' ? record.errcode : null,
        typeof record?.retry_after_ms === 'number'
          ? record.retry_after_ms
          : null,
      );
    }
    if (!record) throw new MatrixRequestError(status, 'M_NOT_JSON');
    return record as T;
  }

  const room = (roomId: string) => `/rooms/${encodeURIComponent(roomId)}`;
  const isStatus = (error: unknown, ...statuses: number[]) =>
    error instanceof MatrixRequestError && statuses.includes(error.status);

  return {
    async whoAmI() {
      const data = await request<{ user_id?: unknown }>(
        'GET',
        '/account/whoami',
      );
      if (typeof data.user_id !== 'string' || !data.user_id.trim()) {
        throw new MatrixRequestError(200, 'M_NO_USER');
      }
      return data.user_id.trim();
    },

    async accountData(matrixUserId, type) {
      try {
        return await request<Record<string, unknown>>(
          'GET',
          `/user/${encodeURIComponent(
            matrixUserId,
          )}/account_data/${encodeURIComponent(type)}`,
        );
      } catch (error) {
        if (isStatus(error, 404)) return null;
        throw error;
      }
    },

    async joinedRooms() {
      const data = await request<{ joined_rooms?: unknown }>(
        'GET',
        '/joined_rooms',
      );
      if (!Array.isArray(data.joined_rooms)) return [];
      return data.joined_rooms.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      );
    },

    async syncRooms({ stateTypes, messagesPerRoom, timeoutMs }) {
      const nothing = { not_types: ['*'] };
      const query = new URLSearchParams({
        timeout: '0',
        // Reading as the person must not show them as online.
        set_presence: 'offline',
        filter: JSON.stringify({
          presence: nothing,
          account_data: nothing,
          room: {
            include_leave: false,
            account_data: nothing,
            ephemeral: nothing,
            state: { types: stateTypes },
            timeline: { types: ['m.room.message'], limit: messagesPerRoom },
          },
        }),
      });
      const data = await request<{ rooms?: unknown }>('GET', '/sync', {
        query,
        timeoutMs,
      });
      return new Map(
        Object.entries(record(record(data.rooms)?.join) ?? {}).map(
          ([roomId, value]) => [roomId, syncedRoom(value)],
        ),
      );
    },

    async joinedMembers(roomId) {
      try {
        const data = await request<{ joined?: unknown }>(
          'GET',
          `${room(roomId)}/joined_members`,
        );
        if (!data.joined || typeof data.joined !== 'object') return [];
        const members: JoinedMember[] = [];
        for (const [userId, value] of Object.entries(
          data.joined as Record<string, unknown>,
        )) {
          const id = userId.trim();
          if (!id) continue;
          const record =
            value && typeof value === 'object' && !Array.isArray(value)
              ? (value as Record<string, unknown>)
              : null;
          const displayName =
            typeof record?.display_name === 'string' &&
            record.display_name.trim()
              ? record.display_name.trim()
              : null;
          members.push({ userId: id, displayName });
        }
        return members;
      } catch (error) {
        if (isStatus(error, 403, 404)) return [];
        throw error;
      }
    },

    async state(roomId, type, key = '') {
      try {
        return await request<Record<string, unknown>>(
          'GET',
          `${room(roomId)}/state/${encodeURIComponent(
            type,
          )}/${encodeURIComponent(key)}`,
        );
      } catch (error) {
        if (isStatus(error, 403, 404)) return null;
        throw error;
      }
    },

    async membership(roomId, matrixUserId) {
      let data: { membership?: unknown };
      try {
        data = await request<{ membership?: unknown }>(
          'GET',
          `${room(roomId)}/state/m.room.member/${encodeURIComponent(
            matrixUserId,
          )}`,
        );
      } catch (error) {
        if (isStatus(error, 404)) return null;
        throw error;
      }
      if (
        typeof data.membership !== 'string' ||
        !MEMBERSHIPS.has(data.membership)
      ) {
        throw new MatrixRequestError(200, 'M_UNKNOWN_MEMBERSHIP');
      }
      return data.membership as MatrixMembership;
    },

    async roomType(roomId) {
      const data = await request<{ type?: unknown }>(
        'GET',
        `${room(roomId)}/state/m.room.create/`,
      );
      return typeof data.type === 'string' && data.type.trim()
        ? data.type.trim()
        : null;
    },

    async messages(roomId, { limit, from, senders }) {
      const query = new URLSearchParams({
        dir: 'b',
        limit: String(limit),
        filter: JSON.stringify({
          types: ['m.room.message'],
          ...(senders ? { senders } : {}),
        }),
      });
      if (from) query.set('from', from);
      const data = await request<{ chunk?: unknown; end?: unknown }>(
        'GET',
        `${room(roomId)}/messages`,
        { query },
      );
      return {
        chunk: Array.isArray(data.chunk) ? data.chunk : [],
        end:
          typeof data.end === 'string' && data.end.trim()
            ? data.end.trim()
            : null,
      };
    },

    async event(roomId, eventId) {
      try {
        return await request<Record<string, unknown>>(
          'GET',
          `${room(roomId)}/event/${encodeURIComponent(eventId)}`,
        );
      } catch (error) {
        if (isStatus(error, 400, 403, 404)) return null;
        throw error;
      }
    },

    async send(roomId, txnId, content) {
      const data = await request<{ event_id?: unknown }>(
        'PUT',
        `${room(roomId)}/send/m.room.message/${encodeURIComponent(txnId)}`,
        { body: content },
      );
      if (typeof data.event_id !== 'string' || !data.event_id.trim()) {
        throw new MatrixRequestError(200, 'M_NO_EVENT');
      }
      return data.event_id.trim();
    },

    async invite(roomId, matrixUserId) {
      await request('POST', `${room(roomId)}/invite`, {
        body: { user_id: matrixUserId },
      });
    },

    async joinAs(roomId, matrixUserId) {
      await request('POST', `/join/${encodeURIComponent(roomId)}`, {
        query: new URLSearchParams({ user_id: matrixUserId }),
        body: {},
      });
    },

    async createRoom({ name, type }) {
      // The same room the app's bot creates (`matrixCreateRoom`): private, invite-only, typed.
      const data = await request<{ room_id?: unknown }>('POST', '/createRoom', {
        body: {
          name: name.trim().slice(0, 120) || 'Conversation',
          preset: 'private_chat',
          visibility: 'private',
          creation_content: { type },
        },
      });
      if (typeof data.room_id !== 'string' || !data.room_id.trim()) {
        throw new MatrixRequestError(200, 'M_NO_ROOM');
      }
      return data.room_id.trim();
    },

    async join(roomId) {
      await request('POST', `/join/${encodeURIComponent(roomId)}`, {
        body: {},
      });
    },

    async leave(roomId) {
      await request('POST', `${room(roomId)}/leave`, { body: {} });
    },

    async powerLevels(roomId) {
      return request<Record<string, unknown>>(
        'GET',
        `${room(roomId)}/state/m.room.power_levels/`,
      );
    },

    async setPowerLevels(roomId, content) {
      await request('PUT', `${room(roomId)}/state/m.room.power_levels/`, {
        body: content,
      });
    },
  };
}
