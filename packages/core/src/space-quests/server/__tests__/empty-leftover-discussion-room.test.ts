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

import { DISCUSSION_PAGE_CAP } from '../../../matrix/human-discussion-count';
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

  it('keeps a room whose messages sit behind more than 50 state events', async () => {
    const statePage = Array.from({ length: 50 }, (_, index) => ({
      type: 'm.room.member',
      sender: `@member${index}:example.org`,
    }));
    matrixListRoomMessages
      .mockResolvedValueOnce({ chunk: statePage, end: 't-older' })
      .mockResolvedValueOnce({
        chunk: [
          {
            type: 'm.room.message',
            sender: '@ada:example.org',
            content: {
              body: 'older than fifty state events',
              msgtype: 'm.text',
            },
          },
        ],
      });
    await expect(
      isEmptyLeftoverDiscussionRoom('!proposal:example.org'),
    ).resolves.toBe(false);
    expect(matrixListRoomMessages).toHaveBeenCalledTimes(2);
    expect(matrixListRoomMessages).toHaveBeenNthCalledWith(
      2,
      '!proposal:example.org',
      'as-token',
      'https://matrix.example.org',
      { limit: 50, from: 't-older' },
    );
  });

  it('does not treat a truncated walk as empty when the page cap is hit', async () => {
    let page = 0;
    matrixListRoomMessages.mockImplementation(async () => {
      page += 1;
      return {
        chunk: [{ type: 'm.room.member', sender: '@bot:example.org' }],
        end: `t-${page}`,
      };
    });
    await expect(
      isEmptyLeftoverDiscussionRoom('!proposal:example.org'),
    ).resolves.toBe(false);
    expect(matrixListRoomMessages).toHaveBeenCalledTimes(DISCUSSION_PAGE_CAP);
  });
});
