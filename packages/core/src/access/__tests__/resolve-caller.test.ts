import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findPersonBySub = vi.fn();
const findChannelPersonId = vi.fn();
const ensureChannelPerson = vi.fn();
vi.mock('../../data-access/people', () => ({
  findPersonBySub: (...a: unknown[]) => findPersonBySub(...a),
  findChannelPersonId: (...a: unknown[]) => findChannelPersonId(...a),
  ensureChannelPerson: (...a: unknown[]) => ensureChannelPerson(...a),
}));

import { bindCallerToChannel, resolveCaller } from '../resolve-caller';

const claims = {
  kind: 'user' as const,
  sub: 'did:privy:abc',
  clientId: 'https://client.example/cimd.json',
  scopes: ['spaces:read'],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('resolveCaller (verified authorization-server claims only)', () => {
  it('builds a user caller with via, looked up by the token subject', async () => {
    findPersonBySub.mockResolvedValue({ id: 9, address: '0xAbC' });
    const r = await resolveCaller(claims);
    expect(findPersonBySub).toHaveBeenCalledWith(
      { actor: { kind: 'service', name: 'identity' } },
      { sub: 'did:privy:abc' },
    );
    expect(r).toMatchObject({
      ok: true,
      caller: {
        kind: 'user',
        address: '0xAbC',
        via: {
          clientId: 'https://client.example/cimd.json',
          scopes: ['spaces:read'],
          spaceGrants: null,
        },
      },
    });
  });

  it('carries the space grants of the token (DB ids)', async () => {
    findPersonBySub.mockResolvedValue({ id: 9, address: null });
    const r = await resolveCaller({ ...claims, spaceGrants: [4, 7] });
    expect(r).toMatchObject({
      ok: true,
      caller: { address: null, via: { spaceGrants: [4, 7] } },
    });
  });

  it('carries the client name of the token, or null when it has none (#2756)', async () => {
    findPersonBySub.mockResolvedValue({ id: 9, address: null });
    expect(
      await resolveCaller({ ...claims, clientName: 'Example AI' }),
    ).toMatchObject({
      ok: true,
      caller: { via: { clientName: 'Example AI' } },
    });
    expect(await resolveCaller(claims)).toMatchObject({
      ok: true,
      caller: { via: { clientName: null } },
    });
  });

  it('a person without a profile is a typed failure, never a guest', async () => {
    findPersonBySub.mockResolvedValue(null);
    const r = await resolveCaller(claims);
    expect(r).toMatchObject({ ok: false, code: 'no_profile' });
    expect(JSON.stringify(r)).not.toContain('guest');
  });
});

describe('bindCallerToChannel (K155)', () => {
  const platform = async () => {
    findPersonBySub.mockResolvedValue({
      id: 9,
      name: 'Alice',
      address: '0xAbC',
    });
    const r = await resolveCaller(claims);
    if (!r.ok) throw new Error('no caller');
    return r.caller;
  };

  it('the platform identity has no numeric id a channel query could take', async () => {
    const caller = await platform();
    expect(caller.identity).toMatchObject({ sub: claims.sub });
    expect(caller.identity).not.toHaveProperty('platformId');
    expect(caller.identity).not.toHaveProperty('id');
    expect(caller).not.toHaveProperty('person');
  });

  it.each(['8bab779e-6b85-41e9-b62b-b39bfcebebc5', 'ams'])(
    'only the local id comes from the channel, asked by subject (%s)',
    async (channelId) => {
      findChannelPersonId.mockResolvedValue(41);
      const r = await bindCallerToChannel(await platform(), channelId, {
        onMissing: 'create',
      });
      expect(ensureChannelPerson).not.toHaveBeenCalled();
      expect(findChannelPersonId).toHaveBeenCalledWith(
        { actor: { kind: 'service', name: 'identity' }, channelId },
        { sub: claims.sub },
      );
      expect(r).toMatchObject({
        ok: true,
        caller: {
          address: '0xAbC',
          person: { id: 41, name: 'Alice' },
          channelId,
        },
      });
    },
  );

  it('only looking: no row on the channel is a typed failure, and nothing is written', async () => {
    findChannelPersonId.mockResolvedValue(null);
    expect(
      await bindCallerToChannel(await platform(), 'ams', {
        onMissing: 'refuse',
      }),
    ).toMatchObject({
      ok: false,
      code: 'no_profile',
    });
    expect(ensureChannelPerson).not.toHaveBeenCalled();
  });

  it('a first authorized request adds the row with the subject only, and logs ids only', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    findChannelPersonId.mockResolvedValue(null);
    ensureChannelPerson.mockResolvedValue({ id: 77, created: true });
    const r = await bindCallerToChannel(await platform(), 'ams', {
      onMissing: 'create',
    });
    expect(ensureChannelPerson).toHaveBeenCalledWith(
      { actor: { kind: 'service', name: 'identity' }, channelId: 'ams' },
      { sub: claims.sub },
    );
    // Identity, address and profile stay the platform's; the row gives only the local id.
    expect(r).toMatchObject({
      ok: true,
      caller: { address: '0xAbC', person: { id: 77, name: 'Alice' } },
    });
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]![1]).toEqual({ channelId: 'ams', personId: 77 });
    expect(JSON.stringify(info.mock.calls)).not.toContain(claims.sub);
    info.mockRestore();
  });

  it('a row another request wrote meanwhile is used, with no log line', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    findChannelPersonId.mockResolvedValue(null);
    ensureChannelPerson.mockResolvedValue({ id: 78, created: false });
    expect(
      await bindCallerToChannel(await platform(), 'ams', {
        onMissing: 'create',
      }),
    ).toMatchObject({ ok: true, caller: { person: { id: 78 } } });
    expect(info).not.toHaveBeenCalled();
    info.mockRestore();
  });
});
