import 'server-only';

import { findCoherenceBySlug } from '../../coherence/server';
import { signalPath } from '../../coherence/signal-path';
import { ensureSignalRoom } from '../../coherence/server/ensure-signal-room';
import {
  getMatrixHomeserverUrl,
  matrixSendTextMessage,
  resolveUserMatrixIdentityForSend,
} from '../../matrix/server/matrix-http-client';
import {
  createBotOwnedRoom,
  joinMatrixUserToRoom,
} from '../../matrix/server/room-membership';
import { decideRoomJoin } from '../../matrix/server/room-access';
import { authorizeSpacePanelInteraction } from '../../space/server/authorize-space-panel-interaction';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import { resolvePersonMatrixUserId } from '../../matrix/server/person-matrix-user-id';
import {
  checkSpaceAccessForSpace,
  findSpaceShellBySlug,
  updateSpaceBySlug,
} from '../../space/server';
import type { DatabaseInstance } from '../../server';

export type HumanChatMessageTarget = 'space_chat' | 'signal_chat';

export type HumanChatNavigationPayload = {
  kind: 'internal';
  href: string;
  open_human_chat: true;
  chat_target: HumanChatMessageTarget;
  room_id: string;
  message_event_id: string;
  signal_slug?: string;
  signal_title?: string;
  label: string;
};

export type SendHumanChatMessageInput = {
  spaceSlug: string;
  message: string;
  target: HumanChatMessageTarget;
  signalSlug?: string;
  lang?: string;
  authToken?: string;
  requestUrlForSessionMatrix?: string;
};

export type SendHumanChatMessageResult =
  | {
      ok: true;
      room_id: string;
      message_event_id: string;
      navigation: HumanChatNavigationPayload;
    }
  | { ok: false; error: string };

const MEMBERS_ONLY_ERROR =
  'Only members and delegates of this space can post in this chat.';

function buildHumanChatNavigation(args: {
  lang: string;
  spaceSlug: string;
  target: HumanChatMessageTarget;
  roomId: string;
  messageEventId: string;
  signalSlug?: string;
  signalTitle?: string;
}): HumanChatNavigationPayload {
  const signalSlug =
    args.target === 'signal_chat' ? args.signalSlug?.trim() : '';
  const href = signalSlug
    ? signalPath(args.lang, args.spaceSlug, signalSlug, {
        msg: args.messageEventId,
      })
    : `/${args.lang}/dho/${args.spaceSlug}?${new URLSearchParams({
        msg: args.messageEventId,
      }).toString()}`;
  const label =
    args.target === 'signal_chat'
      ? args.signalTitle?.trim() || 'Signal conversation'
      : 'Space chat';

  return {
    kind: 'internal',
    href,
    open_human_chat: true,
    chat_target: args.target,
    room_id: args.roomId,
    message_event_id: args.messageEventId,
    ...(args.signalSlug?.trim() ? { signal_slug: args.signalSlug.trim() } : {}),
    ...(args.signalTitle?.trim()
      ? { signal_title: args.signalTitle.trim() }
      : {}),
    label,
  };
}

export async function sendHumanChatMessageForSpace(
  input: SendHumanChatMessageInput,
  { db }: { db: DatabaseInstance },
): Promise<SendHumanChatMessageResult> {
  const spaceSlug = input.spaceSlug.trim();
  const message = input.message.trim();
  const lang = input.lang?.trim() || 'en';

  if (!spaceSlug || !message) {
    return { ok: false, error: 'space slug and message are required.' };
  }

  const homeserver = getMatrixHomeserverUrl();
  if (!homeserver) {
    return {
      ok: false,
      error: 'Human Chat is not configured on this environment.',
    };
  }

  const identity = await resolveUserMatrixIdentityForSend(
    input.authToken,
    input.requestUrlForSessionMatrix,
  );
  if (!identity) {
    return {
      ok: false,
      error:
        'Human Chat is not linked for this account yet. Ask the member to open Human Chat once so their Matrix session is connected, then retry.',
    };
  }
  const { accessToken, matrixUserId } = identity;

  const host = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!host) {
    return { ok: false, error: `Space "${spaceSlug}" was not found.` };
  }

  const access = await checkSpaceAccessForSpace(host, input.authToken);
  if (!access.hasAccess) {
    return { ok: false, error: access.message };
  }

  let targetRoomId = '';
  let signalSlug: string | undefined;
  let signalTitle: string | undefined;

  if (input.target === 'signal_chat') {
    signalSlug = input.signalSlug?.trim();
    if (!signalSlug) {
      return {
        ok: false,
        error: 'signal_slug is required when target is signal_chat.',
      };
    }
    const signal = await findCoherenceBySlug({ slug: signalSlug }, { db });
    if (!signal || signal.spaceId !== host.id) {
      return {
        ok: false,
        error: `Signal "${signalSlug}" was not found in this space.`,
      };
    }
    signalTitle = signal.title?.trim() || signalSlug;
    // A named signal posts in its own room, never in a room the caller names (#2837): the
    // stored room, or one linked now only if the signal still has none.
    let room: Awaited<ReturnType<typeof ensureSignalRoom>>;
    try {
      room = await ensureSignalRoom(
        {
          slug: signalSlug,
          // Full rights go to the signal's creator, never to whoever sends first (#2428).
          resolveAdmin: async ({ creatorId }) =>
            creatorId == null
              ? null
              : resolvePersonMatrixUserId({ personId: creatorId }, { db }),
        },
        { db },
      );
    } catch (error) {
      console.warn('[signal-room] assistant send: room step failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      room = { ok: false, reason: 'not_found' };
    }
    if (!room.ok) {
      return {
        ok: false,
        error:
          room.reason === 'create_failed'
            ? 'Failed to create signal chat room.'
            : room.reason === 'link_failed'
            ? 'Failed to link the signal chat room.'
            : 'Failed to open the signal chat room.',
      };
    }
    targetRoomId = room.roomId;
  } else {
    targetRoomId = host.chatRoomId?.trim() || '';
    if (!targetRoomId) {
      // Only a member or delegate may have the room made.
      const membership = await authorizeSpacePanelInteraction({
        spaceSlug,
        authToken: input.authToken as string,
      });
      if (!membership.authorized) {
        return { ok: false, error: MEMBERS_ONLY_ERROR };
      }
      const created = await createBotOwnedRoom({
        title: `space-${spaceSlug}`,
        roomType: HYPHA_ROOM_TYPES.space,
      });
      if (!created) {
        return {
          ok: false,
          error: 'Failed to create space chat room.',
        };
      }
      targetRoomId = created.roomId;
      try {
        await updateSpaceBySlug(
          { slug: spaceSlug, chatRoomId: targetRoomId },
          { db },
        );
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : 'Failed to link the space chat room.',
        };
      }
    }
  }

  try {
    // The sender is put into the room under the same rule as in the app.
    const decision = await decideRoomJoin(
      {
        roomIdOrAlias: targetRoomId,
        matrixUserId,
        authToken: input.authToken as string,
      },
      { db },
    );
    if (!decision.allowed) {
      return {
        ok: false,
        error:
          decision.reason === 'members_only'
            ? MEMBERS_ONLY_ERROR
            : 'This chat cannot be opened.',
      };
    }
    await joinMatrixUserToRoom({ roomId: targetRoomId, matrixUserId });
    const joinedRoomId = targetRoomId;
    const messageEventId = await matrixSendTextMessage(
      joinedRoomId,
      message,
      accessToken,
      homeserver,
    );

    return {
      ok: true,
      room_id: joinedRoomId,
      message_event_id: messageEventId,
      navigation: buildHumanChatNavigation({
        lang,
        spaceSlug,
        target: input.target,
        roomId: joinedRoomId,
        messageEventId,
        signalSlug,
        signalTitle,
      }),
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : 'Failed to send the Human Chat message.',
    };
  }
}
