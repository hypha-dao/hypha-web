import { beforeEach, describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const listSpaces = vi.fn();
const openChannelSource = vi.fn();
const bindCallerToChannel = vi.fn();
vi.mock('@hypha-platform/core/server', () => ({
  // The platform's caller carries no local id; the channel's bound caller has the channel's own.
  resolveCaller: async () => ({
    ok: true,
    caller: { kind: 'user', identity: { sub: 'did:privy:a' } },
  }),
  listSpaces: (...args: unknown[]) => listSpaces(...args),
  bindCallerToChannel: (...args: unknown[]) => bindCallerToChannel(...args),
  openChannelSource: (...args: unknown[]) => openChannelSource(...args),
}));

import { reachableSpacesForChannel } from '../own-spaces';

const HYPHA = '8bab779e-6b85-41e9-b62b-b39bfcebebc5';
const AMSTERDAM = '11111111-1111-4111-8111-111111111111';
const BOUND = { kind: 'user', person: { id: 77 } };

describe('reachableSpacesForChannel', () => {
  beforeEach(() => {
    listSpaces.mockReset();
    openChannelSource.mockReset().mockResolvedValue(true);
    bindCallerToChannel
      .mockReset()
      .mockResolvedValue({ ok: true, caller: BOUND });
  });

  it("lists the channel's Spaces, sub-spaces too, read in that channel", async () => {
    listSpaces.mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: 1,
            title: 'Hypha',
            slug: 'hypha',
            parentId: null,
            logoUrl: 'https://x/a.png',
          },
          {
            id: 2,
            title: 'Hypha Platform',
            slug: 'hypha-platform',
            parentId: 1,
            logoUrl: null,
          },
        ],
      },
    });
    const result = await reachableSpacesForChannel('did:privy:a', HYPHA);
    expect(openChannelSource).toHaveBeenCalledWith(HYPHA);
    expect(listSpaces).toHaveBeenCalledWith(
      expect.objectContaining({ mine: true, parentOnly: false }),
      // The caller bound in the channel, never the platform's.
      { actor: BOUND, channelId: HYPHA },
    );
    // Archived Spaces stay selectable: the person is still a member of them.
    expect(listSpaces.mock.calls[0]![0]).not.toHaveProperty('omitFlagArchived');
    expect(listSpaces.mock.calls[0]![0]).not.toHaveProperty('omitArchived');
    expect(result).toEqual([
      {
        id: 1,
        title: 'Hypha',
        slug: 'hypha',
        logoUrl: 'https://x/a.png',
      },
      {
        id: 2,
        title: 'Hypha Platform',
        slug: 'hypha-platform',
        logoUrl: null,
      },
    ]);
  });

  it("another channel's list comes from that channel (its id reaches the data layer)", async () => {
    listSpaces.mockResolvedValue({ ok: true, data: { items: [] } });
    expect(await reachableSpacesForChannel('did:privy:a', AMSTERDAM)).toEqual(
      [],
    );
    expect(openChannelSource).toHaveBeenCalledWith(AMSTERDAM);
    expect(listSpaces.mock.calls[0]![1]).toMatchObject({
      channelId: AMSTERDAM,
    });
  });

  it("gives null, listing nothing, when the channel's source cannot be reached", async () => {
    openChannelSource.mockResolvedValue(false);
    expect(
      await reachableSpacesForChannel('did:privy:a', AMSTERDAM),
    ).toBeNull();
    expect(listSpaces).not.toHaveBeenCalled();
  });

  it('gives null, listing nothing, for a person with no row on the channel', async () => {
    bindCallerToChannel.mockResolvedValue({ ok: false, code: 'no_profile' });
    expect(
      await reachableSpacesForChannel('did:privy:a', AMSTERDAM),
    ).toBeNull();
    // The picker only looks: it never adds the person's row to the channel.
    expect(bindCallerToChannel).toHaveBeenCalledWith(
      expect.anything(),
      AMSTERDAM,
      { onMissing: 'refuse' },
    );
    expect(listSpaces).not.toHaveBeenCalled();
  });

  it('gives null when the list cannot be read', async () => {
    listSpaces.mockResolvedValue({ ok: false });
    expect(await reachableSpacesForChannel('did:privy:a', HYPHA)).toBeNull();
  });
});
