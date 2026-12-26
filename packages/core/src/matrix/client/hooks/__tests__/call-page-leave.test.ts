import { isLeftMembershipContent } from 'matrix-js-sdk/lib/matrixrtc/membershipData';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ownCallMembershipStateKey,
  pageLeaveContent,
  pageLeavesToSend,
  sendCallLeaveWithKeepalive,
  shouldSendPageLeave,
} from '../call-page-leave';

const ROOM = '!room:hypha.test';
const ME = '@me:hypha.test';

function setup({
  members = [] as { sender: string; device: string; key: string }[],
  version = '10',
  token = 'token-1' as string | null,
} = {}) {
  let accessToken = token;
  const client = {
    getUserId: () => ME,
    getDeviceId: () => 'DEV',
    getAccessToken: () => accessToken,
    getHomeserverUrl: () => 'https://hs.test/',
    getRoom: () => ({
      getVersion: () => version,
      currentState: {
        getStateEvents: () =>
          members.map(({ sender, device, key }) => ({
            getSender: () => sender,
            getContent: () => ({ device_id: device }),
            getStateKey: () => key,
          })),
      },
    }),
  } as unknown as Parameters<typeof ownCallMembershipStateKey>[0];
  return { client, setToken: (next: string) => (accessToken = next) };
}

describe('ownCallMembershipStateKey', () => {
  it('takes the key this device has in the room, not another device or user', () => {
    const { client } = setup({
      members: [
        { sender: ME, device: 'PHONE', key: 'phone' },
        { sender: '@other:hypha.test', device: 'DEV', key: 'other' },
        { sender: ME, device: 'DEV', key: 'mine' },
      ],
    });
    expect(ownCallMembershipStateKey(client, ROOM)).toBe('mine');
  });

  it('builds it as the SDK does while sync has not brought it', () => {
    expect(ownCallMembershipStateKey(setup().client, ROOM)).toBe(
      `_${ME}_DEV_m.call`,
    );
    const { client } = setup({ version: 'org.matrix.msc3757.10' });
    expect(ownCallMembershipStateKey(client, ROOM)).toBe(`${ME}_DEV_m.call`);
  });
});

describe('pageLeavesToSend', () => {
  const { client } = setup();
  const first = { client, roomId: '!first:x' };
  const second = { client, roomId: '!second:x' };
  const owed = new Map([
    ['a', first],
    ['b', second],
  ]);

  it('sends the call we are in and one left before without confirmation', () => {
    expect(
      pageLeavesToSend(owed, { liveSession: 'b', otherTabRoomId: null }),
    ).toEqual([first, second]);
  });

  it('leaves alone a call left here that another tab is in', () => {
    expect(
      pageLeavesToSend(owed, { liveSession: 'b', otherTabRoomId: '!first:x' }),
    ).toEqual([second]);
  });
});

describe('pageLeaveContent', () => {
  it('reads as left for matrix-js-sdk, and differs from the leave before it', () => {
    const first = pageLeaveContent(1);
    expect(isLeftMembershipContent(first)).toBe(true);
    expect(first).not.toEqual({});
    expect(pageLeaveContent(2)).not.toEqual(first);
  });
});

describe('sendCallLeaveWithKeepalive', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('puts a left membership that outlives the page, with the current token', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000);
    const { client, setToken } = setup();
    const fetchFn = vi.fn().mockResolvedValue(undefined);
    setToken('token-2');
    expect(sendCallLeaveWithKeepalive({ client, roomId: ROOM }, fetchFn)).toBe(
      true,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith(
      'https://hs.test/_matrix/client/v3/rooms/!room%3Ahypha.test/state/' +
        'org.matrix.msc3401.call.member/_%40me%3Ahypha.test_DEV_m.call',
      {
        method: 'PUT',
        keepalive: true,
        headers: {
          Authorization: 'Bearer token-2',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ msc4354_sticky_key: 'left-1000' }),
      },
    );
  });

  it('sends nothing without a token', () => {
    const fetchFn = vi.fn();
    const { client } = setup({ token: null });
    expect(sendCallLeaveWithKeepalive({ client, roomId: ROOM }, fetchFn)).toBe(
      false,
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('shouldSendPageLeave', () => {
  it('always sends from the tab in the call', () => {
    for (const otherTabHoldsRoom of [true, false]) {
      expect(shouldSendPageLeave({ liveInCall: true, otherTabHoldsRoom })).toBe(
        true,
      );
    }
  });

  it('sends an unconfirmed leave unless another tab is in that call', () => {
    expect(
      shouldSendPageLeave({ liveInCall: false, otherTabHoldsRoom: false }),
    ).toBe(true);
    expect(
      shouldSendPageLeave({ liveInCall: false, otherTabHoldsRoom: true }),
    ).toBe(false);
  });
});
