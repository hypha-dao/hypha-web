/**
 * #2955 P2-3: which space a recording is uploaded to.
 *
 * The slug pinned at connect belongs to the room the call was joined in. When the recorded room is
 * that room, it wins over the latest slug (which follows the page and could name another space,
 * making the server refuse with `room_id is not linked to this space`). Without a matching pin the
 * latest slug is used, as before. The auth token is a separate matter and stays latest-first.
 */
export function resolveRecordingUploadSpaceSlug({
  latestSpaceSlug,
  pinned,
  recordedRoomId,
}: {
  latestSpaceSlug: string | null | undefined;
  pinned: { spaceSlug: string; roomId: string } | null | undefined;
  recordedRoomId: string | null | undefined;
}): string | null {
  const room = recordedRoomId?.trim();
  const pinnedSlug = pinned?.spaceSlug?.trim();
  if (pinnedSlug && room && pinned?.roomId?.trim() === room) {
    return pinnedSlug;
  }
  return latestSpaceSlug?.trim() || pinnedSlug || null;
}

export type PinnedUploadContext = {
  authToken: string;
  spaceSlug: string;
  roomId: string;
};

/**
 * #2955 P2-3: the upload pin for the call's room. Once a room is pinned with a space, a later
 * slug for the same room does not replace it (the call's space is fixed at join); the token is
 * refreshed (latest of the same user). A different room starts a new pin.
 */
export function nextPinnedUploadContext(
  previous: PinnedUploadContext | null | undefined,
  next: PinnedUploadContext,
): PinnedUploadContext {
  if (
    previous?.spaceSlug?.trim() &&
    previous.roomId?.trim() === next.roomId.trim()
  ) {
    return { ...previous, authToken: next.authToken };
  }
  return next;
}
