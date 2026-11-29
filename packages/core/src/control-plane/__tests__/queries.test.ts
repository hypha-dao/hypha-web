import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const resolver = vi.hoisted(() => ({
  connectionFor: vi.fn(),
}));
vi.mock('../../data-access/connection', () => resolver);

import {
  CONTROL_PLANE_ACTOR,
  findChannelBySlug,
  findClientRoute,
} from '../queries';

/** A fake Drizzle select chain: records each call and resolves `limit` with the given rows. */
function fakeDb(rows: unknown[]) {
  const calls: { method: string; args: unknown[] }[] = [];
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'from', 'innerJoin', 'leftJoin', 'where']) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.limit = (...args: unknown[]) => {
    calls.push({ method: 'limit', args });
    return Promise.resolve(rows);
  };
  return { db: chain as never, calls };
}

const profile = { clientId: 'client-a', channelId: 'channel-1' };
const channel = { id: 'channel-1', slug: 'hypha', status: 'active' };
const source = { id: 'source-1', channelId: 'channel-1', status: 'active' };

describe('findClientRoute', () => {
  beforeEach(() => resolver.connectionFor.mockReset());

  it('returns the profile, its channel and the active source in one query', async () => {
    const { db, calls } = fakeDb([{ profile, channel, source }]);
    await expect(findClientRoute('client-a', {}, { db })).resolves.toEqual({
      profile,
      channel,
      source,
    });
    expect(calls.map((call) => call.method)).toEqual([
      'select',
      'from',
      'innerJoin',
      'leftJoin',
      'where',
      'limit',
    ]);
    expect(calls.at(-1)?.args).toEqual([1]);
  });

  it('keeps the route when the channel has no active source (source is null)', async () => {
    const { db } = fakeDb([{ profile, channel, source: null }]);
    await expect(findClientRoute('client-a', {}, { db })).resolves.toEqual({
      profile,
      channel,
      source: null,
    });
  });

  it('returns null for a client without a profile', async () => {
    const { db } = fakeDb([]);
    await expect(findClientRoute('unknown', {}, { db })).resolves.toBeNull();
  });

  it('reads the platform database as the control-plane service actor by default', async () => {
    const { db } = fakeDb([]);
    resolver.connectionFor.mockReturnValue(db);
    await findClientRoute('client-a');
    expect(resolver.connectionFor).toHaveBeenCalledWith({
      actor: CONTROL_PLANE_ACTOR,
    });
    expect(CONTROL_PLANE_ACTOR).toEqual({
      kind: 'service',
      name: 'control-plane',
    });
  });
});

describe('findChannelBySlug', () => {
  beforeEach(() => resolver.connectionFor.mockReset());

  it('returns the channel or null', async () => {
    await expect(
      findChannelBySlug('hypha', fakeDb([channel])),
    ).resolves.toEqual(channel);
    await expect(findChannelBySlug('nope', fakeDb([]))).resolves.toBeNull();
  });

  it('reads the platform database as the control-plane service actor by default', async () => {
    const { db } = fakeDb([]);
    resolver.connectionFor.mockReturnValue(db);
    await findChannelBySlug('hypha');
    expect(resolver.connectionFor).toHaveBeenCalledWith({
      actor: CONTROL_PLANE_ACTOR,
    });
  });
});
