import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../data-access/connection', () => ({ connectionFor: vi.fn() }));
vi.mock('../../data-access/sources/instance', () => ({
  getChannelPools: () => {
    throw new Error('the tests inject their own');
  },
}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  DEFAULT_SOURCE_ENVIRONMENT: 'production',
  HYPHA_CHANNEL_ID: '8bab779e-6b85-41e9-b62b-b39bfcebebc5',
  MAIN_SOURCE_PURPOSE: 'main',
  spaces: { id: 'spaces.id' },
}));

import {
  decideChannelAccess,
  resolveChannelAccess,
  type ChannelAccessRow,
} from '../resolver';
import { openChannelSource } from '../channel-source';

const HYPHA = '8bab779e-6b85-41e9-b62b-b39bfcebebc5';
const source = (channelId: string) => ({
  id: `s-${channelId}`,
  channelId,
  sourceType: 'postgres',
  provider: 'neon',
  secretRef: 'enc:x',
  secretKeyId: 'app1',
  version: 1,
});
const row = (over: Partial<ChannelAccessRow> = {}): ChannelAccessRow => ({
  channel: {
    id: 'ams',
    slug: 'amsterdam',
    status: 'active',
    publishVotesOnChain: true,
  },
  grant: { status: 'active', ceiling: ['spaces:read'] },
  ownChannelId: HYPHA,
  source: source('ams'),
  ...over,
});
const on = (audienceChannels: (string | null)[] = ['amsterdam']) => ({
  audienceChannels,
});

describe('decideChannelAccess (no input, no output)', () => {
  it('lets in an active channel with an active grant and a source', () => {
    expect(decideChannelAccess(on(), row())).toEqual({
      ok: true,
      channelId: 'ams',
      slug: 'amsterdam',
      ceiling: ['spaces:read'],
      publishVotesOnChain: true,
    });
  });

  it('carries the channel setting for the on-chain vote record', () => {
    const optedOut = decideChannelAccess(
      on(),
      row({
        channel: {
          id: 'ams',
          slug: 'amsterdam',
          status: 'active',
          publishVotesOnChain: false,
        },
      }),
    );
    expect(optedOut).toMatchObject({ ok: true, publishVotesOnChain: false });
  });

  it.each([
    ['no channel row', { channel: null }],
    [
      'pending',
      {
        channel: {
          id: 'ams',
          slug: 'amsterdam',
          status: 'pending',
          publishVotesOnChain: true,
        },
      },
    ],
    [
      'suspended',
      {
        channel: {
          id: 'ams',
          slug: 'amsterdam',
          status: 'suspended',
          publishVotesOnChain: true,
        },
      },
    ],
    [
      'revoked',
      {
        channel: {
          id: 'ams',
          slug: 'amsterdam',
          status: 'revoked',
          publishVotesOnChain: true,
        },
      },
    ],
  ])('channel_inactive: %s', (_n, over) => {
    expect(decideChannelAccess(on(), row(over as never))).toEqual({
      ok: false,
      code: 'channel_inactive',
    });
  });

  it('grant_missing, then grant_inactive for every status but active', () => {
    expect(decideChannelAccess(on(), row({ grant: null }))).toEqual({
      ok: false,
      code: 'grant_missing',
    });
    for (const status of ['pending', 'suspended', 'revoked'])
      expect(
        decideChannelAccess(
          on(),
          row({ grant: { status, ceiling: ['spaces:read'] } }),
        ),
      ).toEqual({ ok: false, code: 'grant_inactive' });
  });

  it('source_unavailable when the channel has no active main source', () => {
    expect(decideChannelAccess(on(), row({ source: null }))).toEqual({
      ok: false,
      code: 'source_unavailable',
    });
  });

  it("mixed_channels: a token resource naming another channel, or the API resource of the client's own other channel", () => {
    expect(decideChannelAccess(on(['amsterdam', 'hypha']), row())).toEqual({
      ok: false,
      code: 'mixed_channels',
    });
    // The client's own channel is Hypha; an API resource (null) on an Amsterdam request.
    expect(decideChannelAccess(on(['amsterdam', null]), row())).toEqual({
      ok: false,
      code: 'mixed_channels',
    });
    // Refused the same way when the channel is suspended: the token is wrong whatever its state.
    expect(
      decideChannelAccess(
        on(['amsterdam', 'hypha']),
        row({
          channel: {
            id: 'ams',
            slug: 'amsterdam',
            status: 'suspended',
            publishVotesOnChain: true,
          },
        }),
      ),
    ).toEqual({ ok: false, code: 'mixed_channels' });
    // Its own channel is Amsterdam: the API resource is on the same channel.
    expect(
      decideChannelAccess(
        on(['amsterdam', null]),
        row({ ownChannelId: 'ams' }),
      ),
    ).toMatchObject({ ok: true });
  });
});

describe('resolveChannelAccess (reads every time, opens the source)', () => {
  const input = {
    clientId: 'client-a',
    channelSlug: 'amsterdam',
    audienceChannels: ['amsterdam'],
  };

  it('reads on every call, never from a cache: a grant suspended in between is refused at the next', async () => {
    let status = 'active';
    const read = vi.fn(async () =>
      row({ grant: { status, ceiling: ['spaces:read'] } }),
    );
    const prepare = vi.fn(async () => undefined);
    expect(await resolveChannelAccess(input, { read, prepare })).toMatchObject({
      ok: true,
    });
    status = 'suspended';
    expect(await resolveChannelAccess(input, { read, prepare })).toEqual({
      ok: false,
      code: 'grant_inactive',
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("opens another channel's source; never Hypha's (the app database)", async () => {
    const prepare = vi.fn(async () => undefined);
    await resolveChannelAccess(input, { read: async () => row(), prepare });
    expect(prepare).toHaveBeenCalledWith(source('ams'));
    prepare.mockClear();
    const hypha = await resolveChannelAccess(
      { ...input, channelSlug: 'hypha', audienceChannels: ['hypha'] },
      {
        read: async () =>
          row({
            channel: {
              id: HYPHA,
              slug: 'hypha',
              status: 'active',
              publishVotesOnChain: true,
            },
            source: source(HYPHA),
          }),
        prepare,
      },
    );
    expect(hypha).toMatchObject({ ok: true, channelId: HYPHA });
    expect(prepare).not.toHaveBeenCalled();
  });

  it('a source that cannot be opened is source_unavailable, logged by code only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = await resolveChannelAccess(input, {
      read: async () => row(),
      prepare: async () => {
        throw Object.assign(new Error('postgres://u:secret@h/db'), {
          code: 'decrypt_failed',
        });
      },
    });
    expect(r).toEqual({ ok: false, code: 'source_unavailable' });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret@');
    warn.mockRestore();
  });

  it('a refused request opens nothing', async () => {
    const prepare = vi.fn();
    await resolveChannelAccess(input, {
      read: async () => row({ grant: null }),
      prepare,
    });
    expect(prepare).not.toHaveBeenCalled();
  });
});

describe('openChannelSource', () => {
  it('Hypha is always reachable (the app database), with no read', async () => {
    const find = vi.fn();
    expect(await openChannelSource(HYPHA, { find })).toBe(true);
    expect(find).not.toHaveBeenCalled();
  });

  it('another channel: opened when it has an active main source; false otherwise, never a throw', async () => {
    const prepare = vi.fn(async () => undefined);
    expect(
      await openChannelSource('ams', {
        find: async () => source('ams'),
        prepare,
      }),
    ).toBe(true);
    expect(prepare).toHaveBeenCalledWith(source('ams'));
    expect(
      await openChannelSource('ams', { find: async () => null, prepare }),
    ).toBe(false);
    expect(
      await openChannelSource('ams', {
        find: async () => source('ams'),
        prepare: async () => {
          throw new Error('no key');
        },
      }),
    ).toBe(false);
  });
});
