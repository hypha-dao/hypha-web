import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const sentinel = vi.hoisted(() => ({ name: 'server connection' }));
const HYPHA = vi.hoisted(() => '8bab779e-6b85-41e9-b62b-b39bfcebebc5');
vi.mock('@hypha-platform/storage-postgres', () => ({
  db: sentinel,
  HYPHA_CHANNEL_ID: HYPHA,
}));
const pools = vi.hoisted(() => ({
  connection: vi.fn() as (channelId: string) => unknown,
}));
vi.mock('../sources/instance', () => ({ getChannelPools: () => pools }));

import { connectionFor } from '../connection';

const person = {
  kind: 'user',
  person: { id: 1 },
  address: null,
} as never;

describe('connectionFor (the one resolver)', () => {
  beforeEach(() => {
    pools.connection = vi.fn();
  });

  it('gives the Hypha channel the app database, whoever acts', () => {
    expect(connectionFor({ actor: person, channelId: HYPHA })).toBe(sentinel);
    expect(connectionFor({ actor: { kind: 'guest' }, channelId: HYPHA })).toBe(
      sentinel,
    );
    expect(pools.connection).not.toHaveBeenCalled();
  });

  it('gives a platform read (a service with no channel) the app database', () => {
    expect(
      connectionFor({ actor: { kind: 'service', name: 'identity' } }),
    ).toBe(sentinel);
  });

  it("gives another channel its own source's pool", () => {
    const other = { name: 'amsterdam pool' };
    pools.connection = vi.fn(() => other);
    expect(connectionFor({ actor: person, channelId: 'channel-2' })).toBe(
      other,
    );
    expect(pools.connection).toHaveBeenCalledWith('channel-2');
  });

  it('fails closed when another channel was not opened by the edge (never the app database)', () => {
    pools.connection = () => {
      throw new Error('not open');
    };
    expect(() =>
      connectionFor({ actor: person, channelId: 'channel-2' }),
    ).toThrow();
  });

  it('refuses a person request without a channel (a typed hole at run time)', () => {
    expect(() => connectionFor({ actor: person } as never)).toThrow(
      /must name its channel/,
    );
  });
});
