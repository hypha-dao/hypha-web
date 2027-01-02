/** The room belongs to a space the signed-in person is not a member or delegate of. */
export class MatrixRoomMembersOnlyError extends Error {
  constructor() {
    super('Only members and delegates of this space can open this room.');
    this.name = 'MatrixRoomMembersOnlyError';
  }
}

/**
 * The room was created and the person joined on the server, but this browser's sync has not
 * shown it yet. The room exists: a caller that only needs its id can go on with `roomId`
 * (joining is safe to repeat) instead of creating a second one.
 */
export class MatrixRoomNotSyncedError extends Error {
  readonly roomId: string;

  constructor(roomId: string) {
    super('Room not available in Matrix client after creation');
    this.name = 'MatrixRoomNotSyncedError';
    this.roomId = roomId;
  }
}
