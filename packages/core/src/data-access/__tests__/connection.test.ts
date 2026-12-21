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
import {
  createSharedReadCtx,
  createSharedSourceCtx,
  loggableError,
} from '../shared-context';

const personOn = (channelId?: string) =>
  ({ kind: 'user', person: { id: 1 }, address: null, channelId } as never);

describe('connectionFor (the one resolver)', () => {
  beforeEach(() => {
    pools.connection = vi.fn();
  });

  it('gives the Hypha channel the app database', () => {
    expect(connectionFor({ actor: personOn(HYPHA), channelId: HYPHA })).toBe(
      sentinel,
    );
    expect(
      connectionFor({
        actor: { kind: 'service', name: 'job' },
        channelId: HYPHA,
      }),
    ).toBe(sentinel);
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
    expect(
      connectionFor({ actor: personOn('channel-2'), channelId: 'channel-2' }),
    ).toBe(other);
    expect(pools.connection).toHaveBeenCalledWith('channel-2');
  });

  it('fails closed when another channel was not opened by the edge (never the app database)', () => {
    pools.connection = () => {
      throw new Error('not open');
    };
    expect(() =>
      connectionFor({ actor: personOn('channel-2'), channelId: 'channel-2' }),
    ).toThrow('not open');
  });

  it('refuses a person request without a channel (a typed hole at run time)', () => {
    expect(() => connectionFor({ actor: personOn(HYPHA) } as never)).toThrow(
      /must name its channel/,
    );
  });

  it('refuses a person any channel but the one they were bound to, Hypha included', () => {
    for (const [bound, asked] of [
      ['channel-2', HYPHA],
      [HYPHA, 'channel-2'],
      ['channel-2', 'channel-3'],
      [undefined, HYPHA],
    ] as const) {
      expect(() =>
        connectionFor({ actor: personOn(bound), channelId: asked }),
      ).toThrow(/stay in its own channel/);
    }
    expect(pools.connection).not.toHaveBeenCalled();
  });

  it('refuses a guest: a visitor decision reads only the chain', () => {
    expect(() =>
      connectionFor({ actor: { kind: 'guest' }, channelId: HYPHA }),
    ).toThrow(/guest/);
  });

  it('accepts a shared read only when it was opened, and only as it was opened', () => {
    const shared = createSharedReadCtx({
      channelId: HYPHA,
      actor: { kind: 'visitor', address: '0x1' },
      web3SpaceId: 7,
    });
    expect(connectionFor(shared)).toBe(sentinel);
    for (const forged of [
      { ...shared },
      { ...shared, channelId: 'channel-2' },
      { actor: { kind: 'visitor', address: '0x1' }, channelId: HYPHA },
    ]) {
      expect(() => connectionFor(forged as never)).toThrow(/must be opened/);
    }
    expect(() => {
      (shared as { channelId: string }).channelId = 'channel-2';
    }).toThrow();
  });
});

describe('the context for listing a sharing channel', () => {
  const source = () =>
    createSharedSourceCtx({
      channelId: HYPHA,
      actor: { kind: 'visitor', address: '0x1' },
    });

  it('opens its channel only as it was made', () => {
    expect(connectionFor(source())).toBe(sentinel);
    expect(() => connectionFor({ ...source() } as never)).toThrow(
      /must be opened/,
    );
  });

  it('logs only the name and code of an error too', () => {
    expect(loggableError(source(), new Error('host.example'))).toEqual({
      name: 'Error',
      code: undefined,
    });
  });
});

describe('what is logged when a read fails', () => {
  const error = Object.assign(new Error('select secret from host.example'), {
    cause: { code: '08006' },
  });

  it('is the name and code only for a shared source', () => {
    const shared = createSharedReadCtx({
      channelId: 'channel-a',
      actor: { kind: 'visitor', address: null },
      web3SpaceId: 7,
    });
    expect(loggableError(shared, error)).toEqual({
      name: 'Error',
      code: '08006',
    });
  });

  it('is the whole error for the own channel', () => {
    expect(loggableError({ channelId: 'channel-a' }, error)).toBe(error);
  });
});
