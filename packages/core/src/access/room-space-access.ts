import 'server-only';

import {
  openPersonMatrix,
  MatrixRequestError,
} from '../data-access/person-matrix';
import type { ReadCtx } from '../data-access/types';
import type { MessageInboxRoomSpaceAccess } from '../people/server/message-inbox-context';
import { filterSpacesForCaller, isSpaceChosen } from './policy';
import { relationsForSpaces } from './viewer-access';
import { NO_RELATION, isLevelSatisfied } from './visibility-rule';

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
 * The proofs `getMessageInboxContext` needs before it returns anything about
 * a space the caller is not a member of:
 *
 * - the transparency rule (levels and the caller's relations are read in one
 *   batch each; a space the caller's app was not given is decided as a
 *   stranger would see it). `listed` is the level the spaces list uses, for
 *   a space's name and mark. `readable` is the level that opens the space,
 *   for a signal in it: a space can be listed for everyone and still be
 *   closed to them;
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
      const { visible, levels } = await filterSpacesForCaller(
        [...spaces],
        ctx,
        {
          publicData: true,
        },
      );
      // The levels are read; only the caller's relation to each space is
      // asked again, for the level that opens it.
      const own = visible.filter((space) => isSpaceChosen(caller, space.id));
      const relations = await relationsForSpaces(
        ctx,
        own.flatMap(({ web3SpaceId }) =>
          typeof web3SpaceId === 'number' ? [web3SpaceId] : [],
        ),
        (id) => levels.get(id)?.access,
      );
      const readable = visible.filter((space) => {
        const id = space.web3SpaceId;
        if (typeof id !== 'number') return false;
        const relation = isSpaceChosen(caller, space.id)
          ? relations.get(id) ?? NO_RELATION
          : NO_RELATION;
        return isLevelSatisfied(levels.get(id)?.access, relation);
      });
      return {
        listed: new Set(visible.map((space) => space.id)),
        readable: new Set(readable.map((space) => space.id)),
      };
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
