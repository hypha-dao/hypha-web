import { beforeEach, describe, expect, it, vi } from 'vitest';

import { openSignalRoom } from '../../../common/human-chat-panel/signal-room';
import { provisionSignalRoom } from '../provision-signal-room';

const ensureRoomMembers = vi.fn(async (): Promise<string[]> => []);
const sendMessage = vi.fn(async () => ({}));
const onNotice = vi.fn();

const provision = (
  openRoom: () => Promise<string>,
  taggedMatrixUserIds = ['@ana:hs', '@ben:hs'],
) =>
  provisionSignalRoom({
    openRoom,
    taggedMatrixUserIds,
    ensureRoomMembers,
    sendMessage,
    onNotice,
  });

describe('the room of a signal just created (#2837)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureRoomMembers.mockResolvedValue([]);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('tags people in the room another request linked first', async () => {
    await provision(() =>
      openSignalRoom({
        slug: 'fix-the-roof',
        ensure: async () => ({ roomId: '!winner:hs' }),
        join: async (id) => id,
      }),
    );
    expect(ensureRoomMembers).toHaveBeenCalledWith('!winner:hs', [
      '@ana:hs',
      '@ben:hs',
    ]);
    expect(sendMessage.mock.calls).toEqual([
      [
        {
          roomId: '!winner:hs',
          message: '@ana:hs @ben:hs',
          mentionUserIds: ['@ana:hs', '@ben:hs'],
        },
      ],
    ]);
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('tags nobody and shows the notice when there is no room', async () => {
    await provision(async () => {
      throw new Error('not available');
    });
    expect(ensureRoomMembers).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(onNotice.mock.calls).toEqual([
      ['roomProvisionFailed', 'not available'],
    ]);
  });

  it('mentions only the people who could be added, and says so', async () => {
    ensureRoomMembers.mockResolvedValueOnce(['@ben:hs']);
    await provision(async () => '!r:hs');
    expect(sendMessage).toHaveBeenCalledWith({
      roomId: '!r:hs',
      message: '@ana:hs',
      mentionUserIds: ['@ana:hs'],
    });
    expect(onNotice.mock.calls).toEqual([['tagPeopleFailed']]);
  });

  it('shows the tagging notice when the message fails', async () => {
    sendMessage.mockRejectedValueOnce(new Error('offline'));
    await provision(async () => '!r:hs');
    expect(onNotice.mock.calls).toEqual([['tagPeopleFailed', 'offline']]);
  });

  it('sends nothing when nobody is tagged', async () => {
    await provision(async () => '!r:hs', []);
    expect(ensureRoomMembers).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
