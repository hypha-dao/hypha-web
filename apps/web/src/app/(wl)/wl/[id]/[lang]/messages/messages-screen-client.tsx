'use client';

import { SpaceMessagesBody } from '@hypha-platform/epics';

import { WHITE_LABEL_CHAT_CAPABILITIES } from '@web/components/white-label/chat-panel';

/** Client side of the Messages page: the shared list, with the host's features. */
export function WhiteLabelMessagesScreen({ spaceSlug }: { spaceSlug: string }) {
  return (
    <SpaceMessagesBody
      spaceSlug={spaceSlug}
      capabilities={WHITE_LABEL_CHAT_CAPABILITIES}
    />
  );
}
