'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import { Button } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';

import { ActionGate } from '../../common/action-capabilities';
import { type ChatPanelCapabilities } from '../../common/chat-panel-inputs';
import { MessagesInboxShellSkeleton, MyConnections } from './my-connections';

/**
 * Space Messages, after the transparency wrapper has already allowed this
 * visitor. A signed-out person sees the screen and signs in for their own
 * conversations. The personal inbox (no space) keeps AccountRequiredGate.
 */
export function SpaceMessagesBody({
  spaceSlug,
  capabilities,
}: {
  spaceSlug: string;
  capabilities?: Partial<ChatPanelCapabilities>;
}) {
  const { isAuthenticated, isLoading } = useAuthentication();
  if (isLoading) return <MessagesInboxShellSkeleton />;
  if (!isAuthenticated) return <SpaceMessagesSignedOut />;
  return (
    <MyConnections
      section="messages"
      spaceSlug={spaceSlug}
      capabilities={capabilities}
    />
  );
}

export function SpaceMessagesSignedOut() {
  const t = useTranslations('Connections');
  const tSpaces = useTranslations('Spaces');
  const { login, canLogin } = useAuthentication();

  if (!canLogin) {
    return (
      <p className="text-2 text-muted-foreground">
        {tSpaces('accessDeniedReadOnly')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-2 leading-relaxed text-foreground">
        {t('signInForSpaceMessages')}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="outline" type="button" onClick={login}>
          {tSpaces('signIn')}
        </Button>
        <ActionGate
          kind="get-started"
          fullAppPath=""
          label={tSpaces('getStarted')}
        >
          <Button type="button" onClick={login}>
            {tSpaces('getStarted')}
          </Button>
        </ActionGate>
      </div>
    </div>
  );
}
