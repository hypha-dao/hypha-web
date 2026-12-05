'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ExclamationTriangleIcon } from '@radix-ui/react-icons';
import { Button } from '@hypha-platform/ui';
import type { Locale } from '@hypha-platform/i18n';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  useMe,
  useSpaceBySlug,
  type MemberSpaceInvite,
} from '@hypha-platform/core/client';
import {
  isSpaceInviteShare,
  SPACE_INVITE_SHARE,
} from '@hypha-platform/core/space/invite-link';

import { useMemberIntelligence } from '../../common/member-intelligence-swr';
import { MemberHomeInviteBanners } from './member-home-invite-banner';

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
  const { data } = useMemberIntelligence(trimmed || null, {
    enabled: Boolean(trimmed) && !isSpaceInviteShare(trimmed),
  });

  const invite = data?.invites?.find((row) => row.token === trimmed);
  if (invite) {
    return <MemberHomeInviteBanners lang={lang} invites={[invite]} />;
  }
  if (!isSpaceInviteShare(trimmed)) return null;

  return (
    <ShareLinkInviteArrival
      lang={lang}
      spaceSlug={spaceSlug}
      layout={layout}
      theme={theme}
      inviteLang={inviteLang}
    />
  );
}

function ShareLinkInviteArrival({
  lang,
  spaceSlug,
  layout,
  theme,
  inviteLang,
}: {
  lang: Locale;
  spaceSlug: string;
  layout?: string;
  theme?: string;
  inviteLang?: string;
}) {
  const t = useTranslations('MemberHome');
  const { isAuthenticated, login } = useAuthentication();
  const { person, isLoading: isPersonLoading } = useMe();
  const { space, isLoading: isSpaceLoading } = useSpaceBySlug(spaceSlug);
  const [defaults] = useState(() => ({
    layout: layout ?? null,
    theme: theme ?? null,
    locale: inviteLang ?? lang,
  }));

  if (isSpaceLoading || !space) return null;
  if (isAuthenticated && isPersonLoading) return null;

  if (!isAuthenticated || !person?.address) {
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
              {t('inviteBannerBody')}
            </p>
          </div>
        </div>
        <Button
          type="button"
          className="shrink-0"
          onClick={() => {
            void login();
          }}
        >
          {t('inviteSignIn')}
        </Button>
      </div>
    );
  }

  const row: MemberSpaceInvite = {
    id: space.id,
    token: SPACE_INVITE_SHARE,
    spaceId: space.id,
    web3SpaceId: space.web3SpaceId ?? null,
    spaceSlug: space.slug,
    spaceTitle: space.title,
    layout: defaults.layout,
    locale: defaults.locale,
    theme: defaults.theme,
  };
  return <MemberHomeInviteBanners lang={lang} invites={[row]} />;
}
