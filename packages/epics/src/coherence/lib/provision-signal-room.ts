export type SignalRoomNotice = 'roomProvisionFailed' | 'tagPeopleFailed';

/**
 * After a signal is created: open its room, then tag people there (#2837). The room is the one the
 * server gives: a new one, or the one another request (a second tab, an AI app) linked first.
 * Without a room nobody is tagged. Never throws; a failure is a notice.
 */
export async function provisionSignalRoom({
  openRoom,
  taggedMatrixUserIds,
  ensureRoomMembers,
  sendMessage,
  onNotice,
}: {
  openRoom: () => Promise<string>;
  taggedMatrixUserIds: string[];
  /** Adds people to the room; returns the ones that could not be added. */
  ensureRoomMembers: (
    roomId: string,
    matrixUserIds: string[],
  ) => Promise<string[]>;
  sendMessage: (input: {
    roomId: string;
    message: string;
    mentionUserIds: string[];
  }) => Promise<unknown>;
  onNotice: (notice: SignalRoomNotice, detail?: string) => void;
}): Promise<void> {
  let roomId: string;
  try {
    roomId = await openRoom();
  } catch (error) {
    onNotice(
      'roomProvisionFailed',
      error instanceof Error ? error.message : String(error),
    );
    console.warn('Signal created but its chat room is not available:', error);
    return;
  }
  if (taggedMatrixUserIds.length === 0) return;
  // Tags are a normal chat @mention, so the existing mention notification and Messages inbox
  // deliver them.
  try {
    const notJoined = new Set(
      await ensureRoomMembers(roomId, taggedMatrixUserIds),
    );
    const joined = taggedMatrixUserIds.filter((id) => !notJoined.has(id));
    if (joined.length > 0) {
      await sendMessage({
        roomId,
        message: joined.join(' '),
        mentionUserIds: joined,
      });
    }
    if (joined.length < taggedMatrixUserIds.length) onNotice('tagPeopleFailed');
  } catch (error) {
    onNotice(
      'tagPeopleFailed',
      error instanceof Error ? error.message : undefined,
    );
    console.warn('Signal created but tagging people failed:', error);
  }
}
