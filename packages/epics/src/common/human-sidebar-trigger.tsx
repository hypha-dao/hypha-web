'use client';

import { MessageCircle, Phone } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useCompactPanelsMode, useIsMobile } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import { useJwt } from '@hypha-platform/core/use-jwt';

import { useAiPanel, useHumanChatPanel } from './human-chat-panel-context';
import {
  showsHumanChatIcon,
  useIsNetworkContext,
  useIsSpaceContext,
} from './use-is-space-context';
import { useGlobalCallDock } from './global-call-dock-api';
import { useCallMembershipRegistry } from './human-chat-panel/use-call-membership-registry';
import { APP_CHROME_ICON_TRIGGER } from './chrome-radius';
import { useOpenSpacePublicChat } from './use-open-space-public-chat';

function useMutuallyExclusivePanels(): boolean {
  const isCompactPanels = useCompactPanelsMode();
  const isMobile = useIsMobile();
  return isCompactPanels || isMobile === true;
}

export function HumanSidebarTrigger({
  calls = true,
  onOpenIntent,
}: {
  /**
   * Whether a call in another room shows on the button. Off where the
   * delivery has no calls (a white-label host).
   */
  calls?: boolean;
  /**
   * The pointer or the keyboard focus reached the button: an open is likely.
   * The shell uses it to request the panel body ahead of the click. It must
   * not open or change anything.
   */
  onOpenIntent?: () => void;
} = {}) {
  const {
    open,
    toggle,
    openHumanChatPanel,
    focusedSpaceChat,
    unreadMentionCount,
  } = useHumanChatPanel();
  const {
    openPublicChat,
    opening: openingPublicChat,
    error: publicChatError,
  } = useOpenSpacePublicChat();
  const { open: leftOpen, overlayVisible, closeAiPanel } = useAiPanel();
  const t = useTranslations('HumanChatPanel');
  const tCommon = useTranslations('Common');
  const publicChatErrorMessage =
    publicChatError === 'matrix'
      ? tCommon('signIn')
      : publicChatError === 'failed'
      ? t('failedToJoinRoom')
      : null;
  const pathname = usePathname();
  const isSpace = useIsSpaceContext();
  const isNetwork = useIsNetworkContext();
  const mutuallyExclusive = useMutuallyExclusivePanels();
  const { activeRoomId } = useGlobalCallDock();
  const { jwt } = useJwt();
  const elsewhereCallEntries = useCallMembershipRegistry({
    excludeRoomIds: [activeRoomId],
    getAccessToken: async () => jwt,
    hasAccessToken: Boolean(jwt),
  });
  const hasCallElsewhere = calls && elsewhereCallEntries.length > 0;
  const hasUnreadMentions = isSpace && unreadMentionCount > 0;

  if (!showsHumanChatIcon(pathname, isSpace, isNetwork) || open) return null;

  const openPanelLabel = hasUnreadMentions
    ? t('openPanelWithUnreadMentions')
    : t('openPanel');

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onPointerEnter={onOpenIntent}
        onFocus={onOpenIntent}
        onClick={() => {
          if (open) {
            toggle();
            return;
          }
          if (mutuallyExclusive && (leftOpen || overlayVisible)) {
            closeAiPanel();
          }
          if (focusedSpaceChat?.slug) {
            if (openingPublicChat) return;
            void openPublicChat({
              slug: focusedSpaceChat.slug,
              title: focusedSpaceChat.title,
              description: focusedSpaceChat.description,
              memberRoomId: focusedSpaceChat.roomId,
            });
            return;
          }
          // Top-bar chat icon opens the Messages inbox, not Space chat.
          openHumanChatPanel({ spaceRoom: 'messages' });
        }}
        aria-expanded={open}
        aria-describedby={
          publicChatErrorMessage ? 'map-space-public-chat-error' : undefined
        }
        className={APP_CHROME_ICON_TRIGGER}
        title={openPanelLabel}
        aria-label={openPanelLabel}
      >
        <MessageCircle className="craft-icon" />
      </button>
      {publicChatErrorMessage ? (
        <p
          id="map-space-public-chat-error"
          role="status"
          className="absolute right-0 top-full z-20 mt-1 w-max max-w-56 border border-border bg-background px-2 py-1 text-1 text-neutral-11"
        >
          {publicChatErrorMessage}
        </p>
      ) : null}
      {hasCallElsewhere ? (
        <span className="pointer-events-none absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success-9 opacity-60" />
          <span className="relative flex h-[18px] w-[18px] items-center justify-center rounded-full bg-success-9 ring-2 ring-background">
            <Phone className="h-3 w-3 text-white" strokeWidth={2.5} />
          </span>
        </span>
      ) : null}
      {hasUnreadMentions ? (
        <span
          className={
            hasCallElsewhere
              ? 'pointer-events-none absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-warning-9 ring-2 ring-background'
              : 'pointer-events-none absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-warning-9 ring-2 ring-background'
          }
          aria-hidden="true"
          data-testid="human-chat-unread-mention-dot"
        />
      ) : null}
    </span>
  );
}
