/** The room belongs to a space the signed-in person is not a member or delegate of. */
export class MatrixRoomMembersOnlyError extends Error {
  constructor() {
    super('Only members and delegates of this space can open this room.');
    this.name = 'MatrixRoomMembersOnlyError';
  }
}
