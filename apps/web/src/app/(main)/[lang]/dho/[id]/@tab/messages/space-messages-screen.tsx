'use client';

import {
  AccountRequiredGate,
  MessagesInboxShellSkeleton,
  MyConnections,
} from '@hypha-platform/epics';

export function SpaceMessagesScreen({ spaceSlug }: { spaceSlug: string }) {
  return (
    <AccountRequiredGate loadingFallback={<MessagesInboxShellSkeleton />}>
      <MyConnections section="messages" spaceSlug={spaceSlug} />
    </AccountRequiredGate>
  );
}
