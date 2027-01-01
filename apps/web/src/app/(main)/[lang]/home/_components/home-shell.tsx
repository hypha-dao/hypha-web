'use client';

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import type { MemberHomeConnection } from '@hypha-platform/core/member-home-feed';
import { useBootHold } from '@hypha-platform/epics/boot-hold';
import {
  resolveMemberHomeGreetingName,
  resolveMemberHomePhase,
  type MemberHomePhase,
} from '@hypha-platform/epics/member-home-phase';
import type { MemberHomeOpenChat } from '@hypha-platform/epics/member-home-people';
import { useMemberHomePersonActions } from '@hypha-platform/epics/member-home-person-actions';
import { UserSpaceState } from '@hypha-platform/epics/user-space-state';
import { useJwt } from '@hypha-platform/core/use-jwt';
import { useMe } from '@hypha-platform/core/use-me';
import type { Locale } from '@hypha-platform/i18n';
import { Button, Container, Heading } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { HOME_CONTENT } from './home-ui';
import { useHomeFeed } from './use-home-feed';

const MemberHomeChatModal = dynamic(
  () =>
    import('@hypha-platform/epics/member-home-chat-modal').then(
      (mod) => mod.MemberHomeChatModal,
    ),
  { ssr: false },
);

const MemberHomePeople = dynamic(
  () =>
    import('@hypha-platform/epics/member-home-people').then(
      (mod) => mod.MemberHomePeople,
    ),
  { ssr: false },
);

const SpaceAccessDenied = dynamic(
  () =>
    import('@hypha-platform/epics/space-access-denied').then(
      (mod) => mod.SpaceAccessDenied,
    ),
  { ssr: false },
);

const HomeOpenChatContext = createContext<MemberHomeOpenChat | null>(null);

/** Opens a person's conversation from the sensing row (same queue as production). */
export function useHomeOpenChat(): MemberHomeOpenChat {
  const openChat = useContext(HomeOpenChatContext);
  return (
    openChat ??
    (async () => {
      return false;
    })
  );
}

export type HomeGreetingKey =
  | 'greetingMorning'
  | 'greetingAfternoon'
  | 'greetingEvening';

export function homeGreetingKey(date: Date): HomeGreetingKey {
  const hour = date.getHours();
  if (hour < 12) return 'greetingMorning';
  if (hour < 18) return 'greetingAfternoon';
  return 'greetingEvening';
}

/** Time of day in the viewer's zone, read after mount so the server render matches. */
export function useHomeGreetingKey(): HomeGreetingKey | null {
  const [key, setKey] = useState<HomeGreetingKey | null>(null);
  useEffect(() => {
    const update = () => setKey(homeGreetingKey(new Date()));
    update();
    const id = window.setInterval(update, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return key;
}

/**
 * Sign-in state, the profile, and the Home feed, resolved into one phase.
 * A person without a profile goes to signup, as before.
 */
export function useHomeGate(lang: Locale) {
  const router = useRouter();
  const {
    isAuthenticated,
    isLoading: authLoading,
    isLoggingOut,
    user,
  } = useAuthentication();
  const { isLoadingJwt } = useJwt();
  const { person, isLoading: personLoading, meError, revalidate } = useMe();
  const { feed, error, isLoading, retry, markVoted, saveLayout } =
    useHomeFeed();
  // The identity whose profile this session has read. `/me` answers "no
  // profile" both for a new person and for a read that went wrong on the way,
  // so a later "no profile" for the same identity is not a reason to send a
  // member to sign-up. Another identity, or the same one after a sign-out,
  // starts with nothing known.
  const memberId = user?.id ?? null;
  const profileReadFor = useRef<string | null>(null);
  if (!isAuthenticated || isLoggingOut) {
    profileReadFor.current = null;
  } else if (person && memberId && person.sub === memberId) {
    profileReadFor.current = memberId;
  }
  const profileKnown = memberId !== null && profileReadFor.current === memberId;
  const resolved: MemberHomePhase = resolveMemberHomePhase({
    authLoading,
    jwtLoading: isLoadingJwt,
    // A sign-out that has started: the session is still there for a moment,
    // and Home is already not this member's. It shows what it shows to a
    // signed-out visitor from the click on, not from the end of the session.
    authenticated: isAuthenticated && !isLoggingOut,
    personLoading,
    person:
      person === null
        ? profileKnown
          ? 'present'
          : 'none'
        : person
        ? 'present'
        : 'missing',
    meError: Boolean(meError),
    homeLoading: isLoading,
    home: feed === null ? 'none' : feed ? 'present' : 'missing',
    homeError: Boolean(error) && !feed,
  });
  const phase: MemberHomePhase =
    resolved === 'ready' && !feed ? 'loading' : resolved;
  useBootHold('home-screen', phase === 'loading');
  useEffect(() => {
    if (phase === 'signup') router.replace(`/${lang}/profile/signup`);
  }, [lang, phase, router]);
  const greetingName =
    feed?.person.name?.trim() ||
    feed?.person.nickname?.trim() ||
    resolveMemberHomeGreetingName({
      personName: person?.name,
      personNickname: person?.nickname,
      personIsCurrentMember: Boolean(user?.id) && person?.sub === user?.id,
    });
  return {
    phase,
    feed: feed ?? null,
    retry: () => {
      void revalidate();
      retry();
    },
    refreshFeed: retry,
    markVoted,
    saveLayout,
    greetingName,
  };
}

/** What Home shows before there is a feed: signed out, no profile, or a failed read. */
export function HomeGateFallback({
  phase,
  onRetry,
}: {
  phase: MemberHomePhase;
  onRetry: () => void;
}) {
  const t = useTranslations('MemberHome');
  if (phase === 'signed-out') {
    return (
      <div className="w-full min-w-0 overflow-x-clip">
        <Container className="flex min-w-0 flex-col gap-4 py-3 sm:py-4 lg:py-5 xl:gap-9 xl:pt-3 xl:pb-9">
          <header className="xl:hidden">
            <p className="mb-2 text-1 font-bold uppercase text-foreground">
              {t('pageTitleLineOne')}
            </p>
            <h1
              className="text-7 leading-tight sm:text-8"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {t('pageTitleLineTwo')}
            </h1>
          </header>
          <Heading
            size="9"
            color="secondary"
            weight="medium"
            align="center"
            className="hidden flex-col xl:flex"
          >
            <span>{t('pageTitleLineOne')}</span>
            <span>{t('pageTitleLineTwo')}</span>
          </Heading>
          <SpaceAccessDenied userState={UserSpaceState.NOT_LOGGED_IN} />
        </Container>
      </div>
    );
  }
  if (phase === 'signup') {
    return (
      <p className="px-5 py-16 text-center text-2 text-neutral-11">
        {t('loading')}
      </p>
    );
  }
  return (
    <div className="mx-auto max-w-lg px-5 py-20 text-center" role="alert">
      <p className="text-2 text-neutral-11">
        {phase === 'profile-unavailable'
          ? t('profileUnavailable')
          : t('homeUnavailable')}
      </p>
      <Button className="mt-4" type="button" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
}

/**
 * Home chrome inside the app layout: a 48px left rail whose Sparkles control
 * (the app's Hypha AI mark) opens Hypha AI, and the 1312px content column.
 * Also keeps the production person-chat handlers mounted so sensing taps open
 * a direct conversation without waiting for the AI modal.
 */
export function HomeShell({
  lang,
  chatGreeting,
  connections = [],
  chatSpaceSlug = null,
  children,
}: {
  lang: Locale;
  chatGreeting: string;
  connections?: MemberHomeConnection[];
  chatSpaceSlug?: string | null;
  children: ReactNode;
}) {
  const t = useTranslations('HomeFeed');
  const tMember = useTranslations('MemberHome');
  const [chatOpen, setChatOpen] = useState(false);
  // Mounted from the first open, so Radix can run its close focus step.
  const [chatMounted, setChatMounted] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  // Sensing stays registered even while the AI modal is closed.
  const people = useMemberHomePersonActions({
    open: true,
    onHandedOff: () => undefined,
  });
  const trigger = (className?: string) => (
    <button
      type="button"
      onClick={(event) => {
        opener.current = event.currentTarget;
        setChatMounted(true);
        setChatOpen(true);
      }}
      aria-haspopup="dialog"
      aria-expanded={chatOpen}
      aria-label={t('openChat')}
      title={t('openChat')}
      className={cn(
        // The height of the shared Button, so it lines up with CUSTOMIZE HOME.
        'inline-flex size-10 shrink-0 items-center justify-center border border-border bg-card text-foreground transition-colors hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        chatOpen && 'bg-primary text-primary-foreground',
        className,
      )}
      data-testid="home-chat-trigger"
    >
      <Sparkles className="craft-icon" aria-hidden />
    </button>
  );
  return (
    <HomeOpenChatContext.Provider value={people.chat.invoke}>
      {/*
        Avoid min-h-full: the layout already pins the footer with mb-auto inside
        the h-svh scrollport. Filling the scrollport here only fights that gap.
      */}
      <div className="relative -mb-8 -mt-4 flex w-full min-w-0 md:-mt-5">
        <aside
          className="home-chat-rail hidden w-12 shrink-0 border-r border-border lg:block"
          aria-label={t('railLabel')}
        >
          <div className="sticky top-[calc(var(--menu-top-height,70px)+13px)] flex justify-center pt-[13px]">
            {trigger()}
          </div>
        </aside>
        <div className="min-w-0 flex-1 px-4 pb-12 pt-6 sm:px-6 md:pt-8 lg:px-10">
          <div className={cn(HOME_CONTENT, 'relative')}>
            <div className="home-chat-inline absolute right-0 top-0 lg:hidden">
              {trigger()}
            </div>
            {children}
          </div>
        </div>
        <MemberHomePeople
          people={connections}
          chatSpaceSlug={chatSpaceSlug}
          fallbackName={tMember('fallbackMember')}
          onOpenChatReady={people.chat.register}
          onOpenCallReady={people.call.register}
          onOpenVideoReady={people.video.register}
        />
        {chatMounted ? (
          <MemberHomeChatModal
            lang={lang}
            open={chatOpen}
            onOpenChange={setChatOpen}
            greeting={chatGreeting}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              opener.current?.focus();
            }}
          />
        ) : null}
      </div>
    </HomeOpenChatContext.Provider>
  );
}
