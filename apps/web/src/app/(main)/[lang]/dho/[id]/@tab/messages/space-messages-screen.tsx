'use client';

import { SpaceMessagesBody } from '@hypha-platform/epics';

export function SpaceMessagesScreen({ spaceSlug }: { spaceSlug: string }) {
  return <SpaceMessagesBody spaceSlug={spaceSlug} />;
}
