import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const getMatrixBotAsToken = vi.hoisted(() => vi.fn(() => 'as-token'));
const getMatrixHomeserverUrl = vi.hoisted(() =>
  vi.fn(() => 'https://matrix.example.org'),
);
const matrixListRoomMessages = vi.hoisted(() => vi.fn());

vi.mock('../../../matrix/server/matrix-http-client', () => ({
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixListRoomMessages,
}));

import { isEmptyLeftoverDiscussionRoom } from '../empty-leftover-discussion-room';

describe('isEmptyLeftoverDiscussionRoom', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMatrixBotAsToken.mockReturnValue('as-token');
    getMatrixHomeserverUrl.mockReturnValue('https://matrix.example.org');
  });

  it('treats a missing room id as empty', async () => {
    await expect(isEmptyLeftoverDiscussionRoom(null)).resolves.toBe(true);
    expect(matrixListRoomMessages).not.toHaveBeenCalled();
  });

  it('does not replace when the homeserver cannot be reached', async () => {
    getMatrixBotAsToken.mockReturnValue(null);
    await expect(
      isEmptyLeftoverDiscussionRoom('!proposal:example.org'),
    ).resolves.toBe(false);
  });

  it('treats a room with no messages as an empty leftover', async () => {
    matrixListRoomMessages.mockResolvedValueOnce({
      chunk: [{ type: 'm.room.member', sender: '@bot:example.org' }],
    });
    await expect(
      isEmptyLeftoverDiscussionRoom('!proposal:example.org'),
    ).resolves.toBe(true);
  });

  it('keeps a room that already has a message', async () => {
    matrixListRoomMessages.mockResolvedValueOnce({
      chunk: [
        {
          type: 'm.room.message',
          sender: '@ada:example.org',
          content: { body: 'qa3013-439 room msg', msgtype: 'm.text' },
        },
      ],
    });
    await expect(
      isEmptyLeftoverDiscussionRoom('!draft:example.org'),
    ).resolves.toBe(false);
  });
});
