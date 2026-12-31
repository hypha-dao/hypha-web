import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  resolveMemberCaller: vi.fn(),
  getMessageInboxContext: vi.fn(),
  memberReadCtx: vi.fn(),
  roomSpaceAccessFor: vi.fn(),
  requestMatrixEnvironment: vi.fn(),
  matrixEnvironmentFallbackOrder: vi.fn(),
}));

// The route's server calls, without the whole server barrel.
vi.mock('@hypha-platform/core/server', () => mocks);

import { GET, POST } from '../route';

const URL = 'http://localhost/api/v1/people/me/message-inbox-context';
const DB = { sentinel: 'caller-db' };
const PERSON = { id: 7, address: '0x00000000000000000000000000000000000000aa' };
const CTX = { sentinel: 'member-ctx' };
const ACCESS = { sentinel: 'room-space-access' };
const CONTEXT = { spaces: [], signals: [], roomLogos: {}, roomSpaces: {} };

const post = (body: unknown, token: string | null = 'token-a') =>
  POST(
    new NextRequest(URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const get = (search: string) =>
  GET(
    new NextRequest(`${URL}${search}`, {
      headers: { Authorization: 'Bearer token-a' },
    }),
  );

/** What the route asked the lookup for. */
const asked = () => mocks.getMessageInboxContext.mock.calls.at(-1)?.[0];

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.resolveMemberCaller.mockResolvedValue({ person: PERSON, db: DB });
  mocks.getMessageInboxContext.mockResolvedValue(CONTEXT);
  mocks.memberReadCtx.mockReturnValue(CTX);
  mocks.roomSpaceAccessFor.mockReturnValue(ACCESS);
  mocks.requestMatrixEnvironment.mockReturnValue('preview');
  mocks.matrixEnvironmentFallbackOrder.mockReturnValue([
    'preview',
    'production',
  ]);
});

describe('message-inbox-context route', () => {
  it('names rooms for Messages without any room-space proof', async () => {
    const response = await post({ rooms: ['!a:example.org', 7, null] });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(CONTEXT);
    expect(asked()).toEqual({
      memberId: 7,
      walletAddress: PERSON.address,
      joinedRoomIds: ['!a:example.org'],
      roomSpaceAccess: undefined,
    });
    expect(mocks.getMessageInboxContext.mock.calls[0]![1]).toEqual({ db: DB });
    // Messages pays for none of the checks behind `roomSpaces`.
    expect(mocks.roomSpaceAccessFor).not.toHaveBeenCalled();
    expect(mocks.memberReadCtx).not.toHaveBeenCalled();
  });

  it('brings the proofs when the space of each room is asked for', async () => {
    await post({ rooms: ['!a:example.org'], roomSpaces: true });

    // As the signed-in member themselves, through their own chat session.
    expect(mocks.memberReadCtx).toHaveBeenCalledWith(PERSON);
    expect(mocks.requestMatrixEnvironment).toHaveBeenCalledWith(URL);
    expect(mocks.roomSpaceAccessFor).toHaveBeenCalledWith(CTX, {
      environments: ['preview', 'production'],
    });
    expect(asked().roomSpaceAccess).toBe(ACCESS);
    expect(asked().joinedRoomIds).toEqual(['!a:example.org']);
  });

  it('takes only a true flag as asking', async () => {
    for (const roomSpaces of ['true', 1, {}, null]) {
      await post({ rooms: [], roomSpaces });
      expect(asked().roomSpaceAccess).toBeUndefined();
    }
    expect(mocks.roomSpaceAccessFor).not.toHaveBeenCalled();
  });

  it('reads the same two things from a query string', async () => {
    await get('?rooms=!a:example.org,!b:example.org');
    expect(asked().joinedRoomIds).toEqual(['!a:example.org', '!b:example.org']);
    expect(asked().roomSpaceAccess).toBeUndefined();

    await get('?rooms=!a:example.org&roomSpaces=1');
    expect(asked().roomSpaceAccess).toBe(ACCESS);
  });

  it('answers nobody without a session', async () => {
    expect((await post({ rooms: [] }, null)).status).toBe(401);
    mocks.resolveMemberCaller.mockResolvedValue(null);
    expect((await post({ rooms: [], roomSpaces: true })).status).toBe(404);
    expect(mocks.getMessageInboxContext).not.toHaveBeenCalled();
    expect(mocks.roomSpaceAccessFor).not.toHaveBeenCalled();
  });

  it('says the lookup failed without saying why', async () => {
    mocks.getMessageInboxContext.mockRejectedValue(new Error('secret detail'));
    const response = await post({ rooms: [], roomSpaces: true });
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('secret');
  });
});
