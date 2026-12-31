import 'server-only';

import {
  openPersonMatrix,
  MatrixRequestError,
} from '../data-access/person-matrix';
import type { ReadCtx } from '../data-access/types';
import type { MessageInboxRoomSpaceAccess } from '../people/server/message-inbox-context';
import { filterSpacesForCaller, isSpaceChosen } from './policy';

/**
 * Where the caller's joined rooms come from: a list this request already read
 * from their own Matrix session, or the environments in which to open that
 * session (the deployment's first; previews share the homeserver with
 * production, so a person's link may be under another one).
 */
export type RoomSpaceMatrixSource =
  | { joinedRooms: readonly string[] }
  | { environments: readonly (string | null)[] };

/**
 * The proofs `getMessageInboxContext` needs before it names the space that
 * owns a room for someone who is not a member of that space:
 *
 * - the transparency rule, the same one the spaces list uses (levels and the
 *   caller's relations are read in one batch each; a space the caller's app
 *   was not given is decided as a stranger would see it);
 * - the rooms the caller's own Matrix session is in. Never a bot's session:
 *   the homeserver answers for exactly this person.
 *
 * Neither is read until the lookup asks, and each is asked at most once.
 */
export function roomSpaceAccessFor(
  ctx: ReadCtx,
  matrix: RoomSpaceMatrixSource,
): MessageInboxRoomSpaceAccess {
  const caller = ctx.actor;
  return {
    async visibleSpaceIds(spaces) {
      const { visible } = await filterSpacesForCaller([...spaces], ctx, {
        publicData: true,
      });
      return new Set(visible.map((space) => space.id));
    },
    joinedRoomsKnown: 'joinedRooms' in matrix,
    async joinedRoomIds() {
      if ('joinedRooms' in matrix) return matrix.joinedRooms;
      if (caller.kind !== 'user') return [];
      for (const environment of matrix.environments) {
        const person = await openPersonMatrix(ctx, {
          personId: caller.person.id,
          environment,
        });
        if (person.session.kind !== 'ok') continue;
        try {
          return await person.session.session.joinedRooms();
        } catch (error) {
          // The session was refused after all: as if there were none here.
          if (
            error instanceof MatrixRequestError &&
            (error.status === 401 || error.status === 403)
          ) {
            continue;
          }
          throw error;
        }
      }
      return [];
    },
    isSpaceChosen: (spaceId) => isSpaceChosen(caller, spaceId),
  };
}
