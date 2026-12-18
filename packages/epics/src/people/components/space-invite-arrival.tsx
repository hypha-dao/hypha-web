'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { ExclamationTriangleIcon } from '@radix-ui/react-icons';
import { Button } from '@hypha-platform/ui';
import type { Locale } from '@hypha-platform/i18n';
import {
  resolveAccountEntryPath,
  saveAuthReturnPath,
  useAuthentication,
} from '@hypha-platform/authentication';
import {
  useMe,
  useSpaceBySlug,
  type MemberSpaceInvite,
} from '@hypha-platform/core/client';
import {
  isSpaceInviteShare,
  SPACE_INVITE_SHARE,
} from '@hypha-platform/core/space/invite-link';

import { ActionGate } from '../../common/action-capabilities';
import {
  INVITE_QUERY_APPLIED_EVENT,
  readAppLayoutMode,
  subscribeAppLayoutMode,
  type AppLayoutMode,
} from '../../common/app-layout-mode';
import { useMemberIntelligence } from '../../common/member-intelligence-swr';
import { useSpaceMember } from '../../spaces';
import { invitePresentation } from './invite-presentation';
import { MemberHomeInviteBanners } from './member-home-invite-banner';

function subscribeStoredLayout(onStoreChange: () => void) {
  return subscribeAppLayoutMode(() => {
    onStoreChange();
  });
}

function useStoredLayout(): AppLayoutMode {
  return useSyncExternalStore(
    subscribeStoredLayout,
    readAppLayoutMode,
    () => 'complete',
  );
}

/** True once the invite query has been applied, or was already gone. */
function useInviteQueryApplied(): boolean {
  const [applied, setApplied] = useState(false);
  useEffect(() => {
    const mark = () => setApplied(true);
    const params = new URLSearchParams(window.location.search);
    if (!params.has('layout') && !params.has('theme') && !params.has('lang')) {
      mark();
    }
    window.addEventListener(INVITE_QUERY_APPLIED_EVENT, mark);
    return () => window.removeEventListener(INVITE_QUERY_APPLIED_EVENT, mark);
  }, []);
  return applied;
}

/**
 * The invite link opens the space with `?invite=`. A personal invite shows
 * the same banner as Home. A share link (`invite=share`) shows that banner
 * for this space, or a sign-in step when the visitor has no account yet.
 */
export function SpaceInviteArrival({
  lang,
  spaceSlug,
  token,
  layout,
  theme,
  inviteLang,
}: {
  lang: Locale;
  spaceSlug: string;
  token: string;
  layout?: string;
  theme?: string;
  inviteLang?: string;
}) {
  const trimmed = token.trim();
  const { resolvedTheme } = useTheme();
  const liveLayout = useStoredLayout();
  const preferLive = useInviteQueryApplied();
  const { data } = useMemberIntelligence(trimmed || null, {
    enabled: Boolean(trimmed) && !isSpaceInviteShare(trimmed),
  });

  const invite = data?.invites?.find((row) => row.token === trimmed);
  if (invite) {
    const presentation = invitePresentation({
      layout,
      theme,
      inviteLang,
      lang,
      storedLayout: invite.layout,
      storedTheme: invite.theme,
      storedLocale: invite.locale,
      resolvedTheme,
      liveLayout,
      preferLive,
    });
    return (
      <MemberHomeInviteBanners
        lang={lang}
        invites={[
          {
            ...invite,
            layout: presentation.layout,
            theme: presentation.theme,
            locale: presentation.locale,
          },
        ]}
      />
    );
  }
  if (!isSpaceInviteShare(trimmed)) return null;

  return (
    <ShareLinkInviteArrival
      lang={lang}
      spaceSlug={spaceSlug}
      layout={layout}
      theme={theme}
      inviteLang={inviteLang}
      liveLayout={liveLayout}
      preferLive={preferLive}
    />
  );
}

function ShareLinkInviteArrival({
  lang,
  spaceSlug,
  layout,
  theme,
  inviteLang,
  liveLayout,
  preferLive,
}: {
  lang: Locale;
  spaceSlug: string;
  layout?: string;
  theme?: string;
  inviteLang?: string;
  liveLayout: AppLayoutMode;
  preferLive: boolean;
}) {
  const t = useTranslations('MemberHome');
  const tNav = useTranslations('Navigation');
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const {
    isAuthenticated,
    isLoading: authLoading,
    login,
  } = useAuthentication();
  const { person, isLoading: isPersonLoading } = useMe();
  const { space, isLoading: isSpaceLoading } = useSpaceBySlug(spaceSlug);
  const web3SpaceId = space?.web3SpaceId;
  const {
    isMember,
    isMemberLoading,
    error: membershipError,
  } = useSpaceMember({
    spaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
  });

  if (isSpaceLoading || !space) return null;
  // Auth starts signed-out. Showing the banner in that gap, then removing it
  // once the member is known, is the banner that appears and disappears.
  if (authLoading || (isAuthenticated && isPersonLoading)) return null;

  if (!isAuthenticated || !person?.address) {
    const needsAccount = isAuthenticated && !person;
    return (
      <div className="flex flex-col items-stretch gap-3 border border-border bg-background-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <ExclamationTriangleIcon
            width={14}
            height={14}
            className="mt-1 shrink-0 text-neutral-11"
            aria-hidden
          />
          <div className="min-w-0">
            <p
              className="text-3 leading-snug text-foreground"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {t('inviteBannerTitle', { space: space.title })}
            </p>
            <p className="mt-1 text-1 leading-relaxed text-neutral-11">
              {needsAccount
                ? t('inviteBannerFinishAccount')
                : t('inviteBannerSignIn')}
            </p>
          </div>
        </div>
        {needsAccount ? (
          <Button
            type="button"
            className="shrink-0"
            onClick={() => {
              saveAuthReturnPath(
                window.location.pathname,
                window.location.search,
              );
              router.push(resolveAccountEntryPath({ lang, hasProfile: false }));
            }}
          >
            {t('inviteFinishAccount')}
          </Button>
        ) : (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void login();
              }}
            >
              {tNav('signIn')}
            </Button>
            <ActionGate
              kind="get-started"
              fullAppPath={`/${lang}/dho/${spaceSlug}`}
              label={tNav('getStarted')}
            >
              <Button
                type="button"
                onClick={() => {
                  void login();
                }}
              >
                {tNav('getStarted')}
              </Button>
            </ActionGate>
          </div>
        )}
      </div>
    );
  }

  // Accept only after the chain says this person is not a member. A failed
  // lookup leaves that unknown, so the join action stays hidden.
  const confirmedNonMember =
    typeof web3SpaceId === 'number' &&
    isMember === false &&
    !isMemberLoading &&
    !membershipError;
  if (!confirmedNonMember) return null;

  const presentation = invitePresentation({
    layout,
    theme,
    inviteLang,
    lang,
    resolvedTheme,
    liveLayout,
    preferLive,
  });
  const row: MemberSpaceInvite = {
    id: space.id,
    token: SPACE_INVITE_SHARE,
    spaceId: space.id,
    web3SpaceId: space.web3SpaceId ?? null,
    spaceSlug: space.slug,
    spaceTitle: space.title,
    layout: presentation.layout,
    locale: presentation.locale,
    theme: presentation.theme,
  };
  return <MemberHomeInviteBanners lang={lang} invites={[row]} />;
}
