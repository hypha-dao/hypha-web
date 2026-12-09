'use client';

import { DealDetail } from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { useMembers } from '@web/hooks/use-members';

export function DealDetailClient({
  lang,
  spaceSlug,
  dealId,
  humanChatEnabled,
}: {
  lang: Locale;
  spaceSlug: string;
  dealId: number;
  humanChatEnabled: boolean;
}) {
  return (
    <DealDetail
      lang={lang}
      spaceSlug={spaceSlug}
      dealId={dealId}
      useMembers={useMembers}
      humanChatEnabled={humanChatEnabled}
    />
  );
}
