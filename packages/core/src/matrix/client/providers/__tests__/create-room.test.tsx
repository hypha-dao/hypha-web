// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const client = {
    getRoom: vi.fn((_roomId: string): unknown => null),
    getRooms: () => [],
    getUserId: () => '@me:example.org',
    startClient: vi.fn(async () => undefined),
    stopClient: vi.fn(),
    setSyncPresence: vi.fn(async () => undefined),
    setPresence: vi.fn(async () => undefined),
    on: vi.fn(),
    removeListener: vi.fn(),
  };
  return {
    client,
    createBotOwnedRoomAction: vi.fn(),
    token: {
      accessToken: 'token',
      userId: '@me:example.org',
      homeserverUrl: 'http://hs.test',
      deviceId: 'device',
    },
  };
});

vi.mock('matrix-js-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('matrix-js-sdk')>()),
  createClient: () => mocks.client,
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    user: { id: 'me' },
    getAccessToken: async () => 'jwt',
  }),
}));
vi.mock('../../hooks', () => ({
  useMatrixToken: () => ({
    matrixToken: mocks.token,
    isLoading: false,
    error: null,
    refreshMatrixToken: async () => mocks.token,
  }),
}));
vi.mock('../../hooks/matrix-turn-readiness', () => ({
  evaluateMatrixTurnReadiness: async () => undefined,
}));
vi.mock('../../../server/actions', () => ({
  createBotOwnedRoomAction: mocks.createBotOwnedRoomAction,
}));

import { HYPHA_ROOM_TYPES } from '../../../room-types';
import { MatrixProvider, useMatrix } from '../matrix-provider';

let matrix: ReturnType<typeof useMatrix>;
function Probe() {
  matrix = useMatrix();
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('keeps the id of a created room when sync is slow to deliver it', async () => {
  mocks.createBotOwnedRoomAction.mockResolvedValue({
    roomId: '!new:example.org',
  });
  render(
    <MatrixProvider>
      <Probe />
    </MatrixProvider>,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(matrix.isMatrixAvailable).toBe(true);

  const created = matrix.createRoom('Proposal discussion', {
    roomType: HYPHA_ROOM_TYPES.proposal,
    documentSlug: 'proposal-1',
  });
  const settled = expect(created).resolves.toEqual({
    roomId: '!new:example.org',
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  await settled;
  expect(mocks.createBotOwnedRoomAction).toHaveBeenCalledTimes(1);
});
