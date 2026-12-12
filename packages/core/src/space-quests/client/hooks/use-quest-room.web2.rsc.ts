'use client';

import { useCallback } from 'react';
import { useAuthentication } from '@hypha-platform/authentication';

async function authHeaders(
  getAccessToken: () => Promise<string | null>,
): Promise<HeadersInit> {
  try {
    const token = await getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function readRoomId(response: Response, fallback: string) {
  if (!response.ok) {
    throw new Error(fallback);
  }
  const body = (await response.json()) as { roomId?: string };
  const roomId = body.roomId?.trim() ?? '';
  if (!roomId) {
    throw new Error(fallback);
  }
  return { roomId };
}

/** The quest's discussion room: the stored one, or one linked now if it has none. */
export async function ensureQuestRoom(
  {
    spaceSlug,
    questSlug,
  }: {
    spaceSlug: string;
    questSlug: string;
  },
  getAccessToken: () => Promise<string | null>,
): Promise<{ roomId: string }> {
  const response = await fetch(
    `/api/v1/spaces/${encodeURIComponent(
      spaceSlug,
    )}/quests/${encodeURIComponent(questSlug)}/room`,
    {
      method: 'POST',
      headers: await authHeaders(getAccessToken),
    },
  );
  return readRoomId(response, 'The quest discussion room is not available');
}

/** The draft's discussion room: the stored one, or one linked now if it has none. */
export async function ensureQuestDraftRoom(
  {
    spaceSlug,
    draftId,
  }: {
    spaceSlug: string;
    draftId: number;
  },
  getAccessToken: () => Promise<string | null>,
): Promise<{ roomId: string }> {
  const response = await fetch(
    `/api/v1/spaces/${encodeURIComponent(
      spaceSlug,
    )}/quests/drafts/${draftId}/room`,
    {
      method: 'POST',
      headers: await authHeaders(getAccessToken),
    },
  );
  return readRoomId(response, 'The quest discussion room is not available');
}

export function useEnsureQuestRoom() {
  const { getAccessToken } = useAuthentication();
  const ensureQuest = useCallback(
    (arg: { spaceSlug: string; questSlug: string }) =>
      ensureQuestRoom(arg, getAccessToken),
    [getAccessToken],
  );
  const ensureDraft = useCallback(
    (arg: { spaceSlug: string; draftId: number }) =>
      ensureQuestDraftRoom(arg, getAccessToken),
    [getAccessToken],
  );
  return { ensureQuestRoom: ensureQuest, ensureQuestDraftRoom: ensureDraft };
}
