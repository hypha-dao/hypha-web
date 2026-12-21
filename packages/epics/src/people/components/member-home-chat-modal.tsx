'use client';

import { useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Locale } from '@hypha-platform/i18n';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  MemberHomeBanner,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { useMemberIntelligence } from '../../common/member-intelligence-swr';
import { MemberHomeMark } from './member-home-mark';
import { createQueuedPersonAction } from './queued-person-action';
import { HomeWave } from './member-home-wave';
import './member-home-banner.css';

const MemberHomeChat = dynamic(
  () => import('./member-home-chat').then((mod) => mod.MemberHomeChat),
  { ssr: false, loading: () => <ChatPulse /> },
);

const MemberHomePeople = dynamic(
  () => import('./member-home-people').then((mod) => mod.MemberHomePeople),
  { ssr: false },
);

function ChatPulse() {
  return (
    <div className="grid gap-3 px-5 py-4 md:px-6" aria-hidden>
      <HomeWave className="h-3 w-11/12" />
      <HomeWave className="h-3 w-4/5" delayMs={60} />
      <HomeWave className="h-3 w-2/3" delayMs={120} />
    </div>
  );
}

/** A tap that lands before the people chunk registers its handler waits for it. */
function usePersonAction() {
  const queue = useRef<ReturnType<typeof createQueuedPersonAction> | null>(
    null,
  );
  if (!queue.current) queue.current = createQueuedPersonAction();
  const current = queue.current;
  useEffect(() => () => current.cancel(), [current]);
  return current;
}

type MemberHomeChatModalProps = {
  lang: Locale;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  greeting: string;
  /** Where focus goes once the modal closes; the page has no Radix trigger. */
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Hypha AI as a large centered modal over a 45% ink scrim (a full-screen sheet
 * on phones). The conversation is the production home chat; the page behind
 * it does not move.
 */
export function MemberHomeChatModal({
  lang,
  open,
  onOpenChange,
  greeting,
  onCloseAutoFocus,
}: MemberHomeChatModalProps) {
  const t = useTranslations('MemberHome');
  const tHome = useTranslations('HomeFeed');
  const tCommon = useTranslations('Common');
  const chat = usePersonAction();
  const call = usePersonAction();
  const video = usePersonAction();
  // Same key as the spaces rail, so an open Home usually has it cached.
  const {
    data: intelligence,
    error,
    mutate,
  } = useMemberIntelligence(undefined, {
    enabled: open,
    revalidateOnFocus: false,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        onCloseAutoFocus={onCloseAutoFocus}
        overlayClassName="bg-[color-mix(in_srgb,var(--hypha-ink)_45%,transparent)]"
        className={cn(
          '@container/home flex flex-col gap-0 overflow-hidden border-foreground bg-page-background p-0',
          'md:h-[min(760px,calc(100dvh-var(--menu-top-height,70px)-2rem))] md:w-[min(920px,calc(100vw-var(--sidebar-left-width,0px)-var(--sidebar-right-width,0px)-2rem))]',
          'max-md:left-0 max-md:top-0 max-md:h-[100dvh] max-md:max-h-none max-md:w-screen max-md:translate-x-0 max-md:translate-y-0 max-md:border-0',
        )}
        data-testid="home-chat-modal"
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <MemberHomeBanner className="member-home-banner--subtle" />
        </div>
        <div className="relative z-[1] flex shrink-0 items-center justify-end pb-2 pl-4 pr-3 pt-3">
          <DialogClose
            className="inline-flex size-9 items-center justify-center text-foreground hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            aria-label={tCommon('close')}
          >
            <X className="size-4" strokeWidth={1.5} aria-hidden />
          </DialogClose>
        </div>
        <div className="relative z-[1] flex shrink-0 items-center gap-3 px-5 pb-3 md:px-10">
          <MemberHomeMark className="size-6" />
          <DialogTitle
            className="min-w-0 truncate text-[26px] font-normal leading-tight tracking-normal md:text-[32px]"
            style={{ fontFamily: 'var(--font-family-heading)' }}
          >
            {greeting}
          </DialogTitle>
        </div>
        <DialogDescription className="sr-only">
          {tHome('chatDescription')}
        </DialogDescription>
        <div className="relative z-[1] flex min-h-0 flex-1 flex-col md:px-4">
          {intelligence ? (
            <>
              <MemberHomePeople
                people={intelligence.connections}
                chatSpaceSlug={intelligence.chatSpaceSlug}
                fallbackName={t('fallbackMember')}
                onOpenChatReady={chat.register}
                onOpenCallReady={call.register}
                onOpenVideoReady={video.register}
              />
              <MemberHomeChat
                lang={lang}
                intelligence={intelligence}
                onChatPerson={chat.invoke}
                onCallPerson={call.invoke}
                onVideoPerson={video.invoke}
              />
            </>
          ) : error || intelligence === null ? (
            <div
              className="flex flex-wrap items-center gap-3 px-5 py-4 md:px-6"
              role="status"
            >
              <p className="text-1 text-neutral-11">{t('homeUnavailable')}</p>
              <Button
                type="button"
                variant="outline"
                colorVariant="neutral"
                size="sm"
                onClick={() => {
                  void mutate();
                }}
              >
                {t('retry')}
              </Button>
            </div>
          ) : (
            <ChatPulse />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
