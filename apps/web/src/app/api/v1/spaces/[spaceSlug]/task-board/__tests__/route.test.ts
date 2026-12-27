import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  authorizeQuestRead: vi.fn(),
  loadSpaceTaskBoard: vi.fn(),
}));

vi.mock('@hypha-platform/core/server', () => ({
  connectionFor: () => ({}),
  loadSpaceTaskBoard: mocks.loadSpaceTaskBoard,
}));
vi.mock('../../quests/_lib', () => ({
  authorizeQuestRead: mocks.authorizeQuestRead,
}));

import { GET } from '../route';

const get = () =>
  GET(new NextRequest('http://localhost/api/v1/spaces/garden/task-board'), {
    params: Promise.resolve({ spaceSlug: 'garden' }),
  });

beforeEach(() => {
  vi.resetAllMocks();
});

describe('GET space task board', () => {
  it('returns the board when the space turned it on', async () => {
    const board = { spaceSlug: 'garden', lanes: [] };
    mocks.authorizeQuestRead.mockResolvedValue({
      ok: true,
      space: { id: 5, taskBoardEnabled: true },
    });
    mocks.loadSpaceTaskBoard.mockResolvedValue(board);

    const res = await get();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual(board);
    expect(mocks.loadSpaceTaskBoard).toHaveBeenCalledWith(
      { spaceId: 5, spaceSlug: 'garden' },
      expect.anything(),
    );
  });

  it('is a 404 that reads no tasks when the space has it off', async () => {
    mocks.authorizeQuestRead.mockResolvedValue({
      ok: true,
      space: { taskBoardEnabled: false },
    });

    const res = await get();

    expect(res.status).toBe(404);
    expect(mocks.loadSpaceTaskBoard).not.toHaveBeenCalled();
  });

  it('refuses a caller who cannot read the space', async () => {
    mocks.authorizeQuestRead.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    });

    const res = await get();

    expect(res.status).toBe(403);
    expect(mocks.loadSpaceTaskBoard).not.toHaveBeenCalled();
  });
});
