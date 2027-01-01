import type * as MatrixSdk from 'matrix-js-sdk';

/**
 * #3043: taking this device's call membership back while the page goes away. matrix-js-sdk's own
 * leave is an ordinary request, lost with the page, and the membership then stays for 4 hours.
 */

const CALL_MEMBER_EVENT_TYPE = 'org.matrix.msc3401.call.member';

type LeaveClient = Pick<
  MatrixSdk.MatrixClient,
  'getUserId' | 'getDeviceId' | 'getAccessToken' | 'getHomeserverUrl'
> & {
  getRoom: (
    roomId: string,
  ) => Pick<MatrixSdk.Room, 'currentState' | 'getVersion'> | null;
};

/** A membership this tab published and has not confirmed as removed. */
export type OwedCallLeave = { client: LeaveClient; roomId: string };

/**
 * The state key of this device's membership: the one in the room, or, when sync has not brought
 * it yet, built as matrix-js-sdk does (`MembershipManager.makeMembershipStateKey`).
 */
export function ownCallMembershipStateKey(
  client: LeaveClient,
  roomId: string,
): string | null {
  const userId = client.getUserId();
  /** The running client's: a token refresh can answer with another device. */
  const deviceId = client.getDeviceId();
  if (!userId || !deviceId) return null;
  const room = client.getRoom(roomId);
  const published = room?.currentState
    .getStateEvents(CALL_MEMBER_EVENT_TYPE)
    .find(
      (event) =>
        event.getSender() === userId &&
        event.getContent().device_id === deviceId,
    )
    ?.getStateKey();
  if (published) return published;
  const key = `${userId}_${deviceId}_m.call`;
  return /^org\.matrix\.msc(3757|3779)\b/.test(room?.getVersion() ?? '')
    ? key
    : `_${key}`;
}

/**
 * Every tab of a browser shares the device, so also the membership. A tab in the call always
 * sends: sent wrongly, the SDK of the tab still in the call publishes it again; not sent, the call
 * looks active for hours. One that already left, unconfirmed, must not end another tab's call.
 */
export function shouldSendPageLeave(input: {
  liveInCall: boolean;
  otherTabHoldsRoom: boolean;
}): boolean {
  return input.liveInCall || !input.otherTabHoldsRoom;
}

/**
 * The owed leaves to send as the page goes away. Kept per session, one per room: after moving to
 * another call, the leave of the first can still be unconfirmed.
 */
export function pageLeavesToSend<Session>(
  owed: ReadonlyMap<Session, OwedCallLeave>,
  input: { liveSession: Session | null; otherTabRoomId: string | null },
): OwedCallLeave[] {
  return [...owed]
    .filter(([session, { roomId }]) =>
      shouldSendPageLeave({
        liveInCall: session === input.liveSession,
        otherTabHoldsRoom: roomId === input.otherTabRoomId,
      }),
    )
    .map(([, leave]) => leave);
}

/**
 * A left membership, as matrix-js-sdk reads it (`isLeftMembershipContent`), and never the same
 * twice. Dendrite drops a state event equal to the current one, and a tab closed while its join is
 * still being stored is compared with the leave before it: a plain `{}` was lost, the join stayed.
 */
export function pageLeaveContent(now = Date.now()): Record<string, string> {
  return { msc4354_sticky_key: `left-${now}` };
}

/** Sends the leave so that it outlives the page. Returns whether it was sent. */
export function sendCallLeaveWithKeepalive(
  { client, roomId }: OwedCallLeave,
  fetchFn: typeof fetch = fetch,
): boolean {
  /** Read now: the token changes without a new client. */
  const token = client.getAccessToken();
  const stateKey = ownCallMembershipStateKey(client, roomId);
  if (!token || !stateKey) return false;
  const path = [roomId, 'state', CALL_MEMBER_EVENT_TYPE, stateKey]
    .map(encodeURIComponent)
    .join('/');
  const base = client.getHomeserverUrl().replace(/\/$/, '');
  try {
    void fetchFn(`${base}/_matrix/client/v3/rooms/${path}`, {
      method: 'PUT',
      keepalive: true,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(pageLeaveContent()),
    }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}
