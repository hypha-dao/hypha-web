import 'server-only';

import {
  MatrixRequestError,
  type RoomSession,
} from '../../data-access/person-matrix';
import { mapLimited } from './map-limited';

/**
 * How the Messages reads stay useful when Matrix is slow or limits the rate: short retries, a time
 * budget, and one failing room not failing the others. The logs here carry fixed words, the HTTP
 * status and the Matrix error code only: never a token, a room id or message text.
 */

/** Which part of a Messages read failed: the fixed words of the log lines. */
export type MessagesReadStep =
  | 'joined_rooms'
  | 'sync'
  | 'inbox'
  | 'inspect'
  | 'grants'
  | 'read'
  | 'people';

/** Retries after a 429, per request. */
export const READ_RETRIES_MAX = 2;
/** The longest wait before one retry, whatever the homeserver asks for. */
export const READ_RETRY_WAIT_MAX_MS = 1_000;
const READ_RETRY_WAIT_DEFAULT_MS = 500;

/**
 * Time after which a Messages read starts no new Matrix request, counted from the start of the
 * call. A request already in flight can take 5 s more, which stays inside the 20 s deadline of the
 * MCP tools (`DEFAULT_DEADLINE_MS`).
 */
export const MESSAGES_READ_BUDGET_MS = 14_000;
/** The part of it that classifying the whole inbox may use before messages are read. */
export const MESSAGES_INSPECT_BUDGET_MS = 11_000;
/**
 * How long the one request that covers every room may take. Longer than any other request, and
 * short enough to leave time for reading rooms one by one when it fails.
 */
export const MESSAGES_SYNC_TIMEOUT_MS = 8_000;
/** `errcode` of a request not sent because the time budget was spent. */
export const READ_BUDGET_ERRCODE = 'M_READ_BUDGET_SPENT';

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The reads of `session` that Messages uses, each retried briefly on a 429 and none started after
 * `deadlineMs` (epoch). The homeserver limits the account, not the request, so a 429 holds back
 * every read of this session for the time asked. Writes are not wrapped.
 */
export function boundedReads(
  session: RoomSession,
  deadlineMs: number,
): RoomSession {
  let until = deadlineMs;
  let pausedUntil = 0;
  const read = async <T>(request: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt += 1) {
      while (Date.now() < pausedUntil && Date.now() < until) {
        await wait(pausedUntil - Date.now());
      }
      if (Date.now() >= until) {
        throw new MatrixRequestError(0, READ_BUDGET_ERRCODE);
      }
      try {
        return await request();
      } catch (error) {
        if (!(error instanceof MatrixRequestError) || error.status !== 429) {
          throw error;
        }
        const pause = Math.min(
          READ_RETRY_WAIT_MAX_MS,
          Math.max(0, error.retryAfterMs ?? READ_RETRY_WAIT_DEFAULT_MS),
        );
        // Before giving up: the other reads of the session wait too, also after the last 429 of
        // this one.
        pausedUntil = Math.max(pausedUntil, Date.now() + pause);
        if (attempt >= READ_RETRIES_MAX) throw error;
        if (Date.now() + pause >= until) {
          // The wait asked for does not fit: send nothing more, rather than press a homeserver
          // that is limiting the rate with the rooms still waiting.
          until = Date.now();
          throw error;
        }
      }
    }
  };
  return {
    ...session,
    joinedRooms: () => read(() => session.joinedRooms()),
    syncRooms: (options) => read(() => session.syncRooms(options)),
    joinedMembers: (roomId) => read(() => session.joinedMembers(roomId)),
    state: (roomId, type, key) => read(() => session.state(roomId, type, key)),
    roomType: (roomId) => read(() => session.roomType(roomId)),
    messages: (roomId, options) =>
      read(() => session.messages(roomId, options)),
  };
}

/** What a log line may say about an error. */
export function readErrorFields(error: unknown): {
  error: string;
  status: number | null;
  errcode: string | null;
  /** On a 429 only: the wait the homeserver asked for. */
  retryAfterMs?: number | null;
} {
  const matrix = error instanceof MatrixRequestError ? error : null;
  return {
    error: error instanceof Error ? error.name : 'unknown',
    status: matrix?.status ?? null,
    errcode: matrix?.errcode ?? null,
    ...(matrix?.status === 429 ? { retryAfterMs: matrix.retryAfterMs } : {}),
  };
}

/**
 * Run `fn` for every room. A room whose Matrix request fails is left out and `partial` is true;
 * when every room failed, the first error is thrown, so an outage never looks like an empty inbox.
 * Any other error (the database) fails the whole read. Failures are logged as one line per step,
 * status and error code with the number of rooms, so a large inbox cannot flood the log.
 */
export async function mapRooms<T, R>(
  rooms: readonly T[],
  {
    concurrency,
    step,
    log,
    allMayFail = false,
  }: {
    concurrency: number;
    step: MessagesReadStep;
    log: string;
    /** Do not throw when every room fails: the caller can do without the results. */
    allMayFail?: boolean;
  },
  fn: (room: T) => Promise<R>,
): Promise<{ results: R[]; partial: boolean }> {
  const errors: MatrixRequestError[] = [];
  const settled = await mapLimited(rooms, concurrency, async (room) => {
    try {
      return { value: await fn(room) };
    } catch (error) {
      if (!(error instanceof MatrixRequestError)) throw error;
      errors.push(error);
      return null;
    }
  });
  const groups = new Map<
    string,
    ReturnType<typeof readErrorFields> & { rooms: number }
  >();
  for (const error of errors) {
    const key = `${error.status} ${error.errcode}`;
    const group = groups.get(key);
    if (group) group.rooms += 1;
    else groups.set(key, { ...readErrorFields(error), rooms: 1 });
  }
  for (const group of groups.values()) {
    console.error(log, { step, ...group });
  }
  if (!allMayFail && errors.length > 0 && errors.length === rooms.length) {
    throw errors[0];
  }
  return {
    results: settled.flatMap((entry) => (entry ? [entry.value] : [])),
    partial: errors.length > 0,
  };
}
