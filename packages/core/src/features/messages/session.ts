import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  openPersonMatrix,
  type PersonMatrix,
} from '../../data-access/person-matrix';
import { failure, type Failure } from '../../access/failure';
import type { RoomSession } from '../../matrix/server/room-session';

export type PersonChatSession = {
  person: PersonMatrix;
  matrixUserId: string;
  session: RoomSession;
};

/**
 * The person's own Matrix session for Messages. Direct messages and group chats have no
 * read-only bot preview: only rooms they have joined, as themselves. Never joins a room.
 */
export async function requirePersonChatSession(
  ctx: ReadCtx,
  environment: string | null,
): Promise<{ ok: true; data: PersonChatSession } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const person = await openPersonMatrix(ctx, {
    personId: caller.person.id,
    environment,
  });
  if (person.session.kind !== 'ok') {
    return failure('discussion_unavailable', 'Messages cannot be read.', {
      field: 'not_linked',
      reason: person.session.why,
    });
  }
  return {
    ok: true,
    data: {
      person,
      matrixUserId: person.session.matrixUserId,
      session: person.session.session,
    },
  };
}
