'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@hypha-platform/ui';
import { switchAccountPath } from './paths';

/** "Use a different account": signs the current one out, then comes back to this operation. */
export function SwitchAccount({
  channel,
  operationId,
  lang,
}: {
  channel: string;
  operationId: string;
  lang?: string | null;
}) {
  const t = useTranslations('AuthServer.login');
  return (
    <Button asChild variant="outline">
      <a href={switchAccountPath(channel, operationId, lang)}>
        {t('useDifferentAccount')}
      </a>
    </Button>
  );
}
