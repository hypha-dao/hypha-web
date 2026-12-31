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
  it('names rooms for the member, and always brings the proofs of access', async () => {
    const response = await post({ rooms: ['!a:example.org', 7, null] });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(CONTEXT);
    expect(asked()).toEqual({
      memberId: 7,
      walletAddress: PERSON.address,
      joinedRoomIds: ['!a:example.org'],
      roomSpaceAccess: ACCESS,
    });
    expect(mocks.getMessageInboxContext.mock.calls[0]![1]).toEqual({ db: DB });
    // As the signed-in member themselves, through their own chat session.
    expect(mocks.memberReadCtx).toHaveBeenCalledWith(PERSON);
    expect(mocks.requestMatrixEnvironment).toHaveBeenCalledWith(URL);
    expect(mocks.roomSpaceAccessFor).toHaveBeenCalledWith(CTX, {
      environments: ['preview', 'production'],
    });
  });

  // The room ids come from the browser. Nothing the request says can switch
  // the checks off: there is no way to ask for labels without them.
  it('brings the proofs whatever the request says about room spaces', async () => {
    for (const roomSpaces of [undefined, false, true, 'true', 0, null]) {
      await post({ rooms: ['!a:example.org'], roomSpaces });
      expect(asked().roomSpaceAccess).toBe(ACCESS);
    }
    await get('?rooms=!a:example.org&roomSpaces=0');
    expect(asked().roomSpaceAccess).toBe(ACCESS);
  });

  it('reads the rooms from a query string too, and none when there is none', async () => {
    await get('?rooms=!a:example.org,!b:example.org');
    expect(asked().joinedRoomIds).toEqual(['!a:example.org', '!b:example.org']);
    expect(asked().roomSpaceAccess).toBe(ACCESS);

    // The Messages badge asks with no rooms at all.
    await get('');
    expect(asked().joinedRoomIds).toEqual([]);
    expect(asked().roomSpaceAccess).toBe(ACCESS);
  });

  it('answers nobody without a session', async () => {
    expect((await post({ rooms: [] }, null)).status).toBe(401);
    mocks.resolveMemberCaller.mockResolvedValue(null);
    expect((await post({ rooms: [] })).status).toBe(404);
    expect(mocks.getMessageInboxContext).not.toHaveBeenCalled();
    expect(mocks.roomSpaceAccessFor).not.toHaveBeenCalled();
  });

  it('says the lookup failed without saying why', async () => {
    mocks.getMessageInboxContext.mockRejectedValue(new Error('secret detail'));
    const response = await post({ rooms: [] });
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('secret');
  });
});
