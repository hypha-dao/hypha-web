'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ExclamationTriangleIcon } from '@radix-ui/react-icons';
import { Button } from '@hypha-platform/ui';
import type { Locale } from '@hypha-platform/i18n';
import { useAuthentication } from '@hypha-platform/authentication';
import { useMe, type MemberSpaceInvite } from '@hypha-platform/core/client';
import { isSpaceInviteCode } from '@hypha-platform/core/space/invite-link';

import { useMemberIntelligence } from '../../common/member-intelligence-swr';
import { MemberHomeInviteBanners } from './member-home-invite-banner';

type ShareTarget = {
  spaceId: number;
  web3SpaceId: number | null;
  spaceSlug: string;
  spaceTitle: string;
};

/**
 * The invite link opens the space with `?invite=`. A personal invite shows
 * the same banner as Home. A shareable code (anyone, like Discord) shows
 * that banner too, or a sign-in step when the visitor has no account yet.
 */
export function SpaceInviteArrival({
  lang,
  token,
  layout,
  theme,
  inviteLang,
}: {
  lang: Locale;
  token: string;
  layout?: string;
  theme?: string;
  inviteLang?: string;
}) {
  const trimmed = token.trim();
  const { data } = useMemberIntelligence(trimmed || null, {
    enabled: Boolean(trimmed),
  });

  const invite = data?.invites?.find((row) => row.token === trimmed);
  if (invite) {
    return <MemberHomeInviteBanners lang={lang} invites={[invite]} />;
  }
  if (!isSpaceInviteCode(trimmed)) return null;

  return (
    <ShareLinkInviteArrival
      lang={lang}
      code={trimmed}
      layout={layout}
      theme={theme}
      inviteLang={inviteLang}
    />
  );
}

function ShareLinkInviteArrival({
  lang,
  code,
  layout,
  theme,
  inviteLang,
}: {
  lang: Locale;
  code: string;
  layout?: string;
  theme?: string;
  inviteLang?: string;
}) {
  const t = useTranslations('MemberHome');
  const { isAuthenticated, login } = useAuthentication();
  const { person, isLoading: isPersonLoading } = useMe();
  const [share, setShare] = useState<ShareTarget | null>(null);
  const [defaults] = useState(() => ({
    layout: layout ?? null,
    theme: theme ?? null,
    locale: inviteLang ?? lang,
  }));

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/v1/invite-links/${encodeURIComponent(code)}`)
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as ShareTarget;
      })
      .then((body) => {
        if (cancelled) return;
        if (!body?.spaceSlug) {
          setShare(null);
          return;
        }
        setShare(body);
      })
      .catch(() => {
        if (!cancelled) setShare(null);
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  if (!share) return null;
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
              {t('inviteBannerTitle', { space: share.spaceTitle })}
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
    id: share.spaceId,
    token: code,
    spaceId: share.spaceId,
    web3SpaceId: share.web3SpaceId,
    spaceSlug: share.spaceSlug,
    spaceTitle: share.spaceTitle,
    layout: defaults.layout,
    locale: defaults.locale,
    theme: defaults.theme,
  };
  return <MemberHomeInviteBanners lang={lang} invites={[row]} />;
}
