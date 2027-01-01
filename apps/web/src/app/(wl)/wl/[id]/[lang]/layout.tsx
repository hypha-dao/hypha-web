import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { routing } from '@hypha-platform/i18n';
// One module per import, not the `@hypha-platform/epics` index: a server file
// that imports the index makes every browser module the index re-exports part
// of this layout's first load.
import { SpaceAccentPortalBridge } from '@hypha-platform/epics/space-accent-portal';
import {
  SpaceThemeDocumentStyle,
  SpaceThemeFrame,
} from '@hypha-platform/epics/space-theme-frame';
import { SpaceThemePreviewProvider } from '@hypha-platform/epics/space-theme-preview';
import { SpaceCallJoinHeroBanner } from '@hypha-platform/epics/space-call-join-hero-banner';
import { SpaceCreatedOnText } from '@hypha-platform/epics/formatted-local-date-time';
import { isSafeImageUrl } from '@hypha-platform/epics/safe-image-url';
import {
  DEFAULT_SPACE_AVATAR_IMAGE,
  DEFAULT_SPACE_LEAD_IMAGE,
  fetchSpaceDetails,
  fetchSpaceProposalsIds,
} from '@hypha-platform/core/client';
import {
  getEnableCoherence,
  getEnableSpaceMemory,
} from '@hypha-platform/feature-flags';
import { canConvertToBigInt } from '@hypha-platform/ui-utils';
import { Container } from '@hypha-platform/ui';

import { LiveSpaceHero } from '@web/app/(main)/[lang]/dho/[id]/_components/live-space-hero';
import {
  WL_AUTH_HEADER,
  WL_MODE_HEADER,
  WL_SPACE_HEADER,
  authKindFor,
  readAuthConfigHeader,
} from '@web/lib/white-label';
import { WhiteLabelSignOutReload } from '@web/components/white-label/auth-control';
import { WhiteLabelShell } from '@web/components/white-label/shell';
import { WhiteLabelChatPanel } from '@web/components/white-label/chat-panel';
import { isWhiteLabelCallsOn, isWhiteLabelChatOn } from '../../../_lib/chat';
import { resolveSpaceThemePaint } from '@hypha-platform/core/space/theme';
import { getWhiteLabelSpace } from '../../../_lib/space';
import { getSpaceTabs } from '../../../_lib/tabs';

import '@web/app/(main)/[lang]/_shared/space-accent.css';

async function getCounts(web3SpaceId: unknown): Promise<{
  members: number | null;
  agreements: number | null;
}> {
  if (!canConvertToBigInt(web3SpaceId)) {
    return { members: null, agreements: null };
  }
  const id = BigInt(web3SpaceId);
  const [members, agreements] = await Promise.all([
    fetchSpaceDetails({ spaceIds: [id] })
      .then(([details]) => details?.members?.length ?? null)
      .catch(() => null),
    fetchSpaceProposalsIds({ spaceIds: [id] })
      .then(([proposals]) => proposals?.accepted?.length ?? 0)
      .catch(() => null),
  ]);
  return { members, agreements };
}

/**
 * Space frame of the white-label tree: the shell (top bar and section menu),
 * hero and page, the same on a mapped host and in the iframe. No settings,
 * subscription, membership CTA or aside panel; the call banner only on a host
 * whose partner site has calls on.
 */
export default async function WhiteLabelSpaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string; lang: string }>;
}) {
  const { id: slug, lang } = await params;
  const requestHeaders = await headers();
  // The URL must name the Space middleware resolved, and a locale we serve.
  if (
    slug !== requestHeaders.get(WL_SPACE_HEADER) ||
    !routing.locales.includes(lang as (typeof routing.locales)[number])
  ) {
    notFound();
  }

  // Sign in / out only on a mapped host with login settings (same rule as the
  // auth provider chosen by the root layout).
  const showAuthControl =
    authKindFor(
      requestHeaders.get(WL_MODE_HEADER) === 'host' ? 'host' : 'embed',
      readAuthConfigHeader(requestHeaders.get(WL_AUTH_HEADER)),
    ) === 'privy';

  // One tab shown (a client's list, or what the Space leaves) shows no menu
  // (decided here for a one-item list, so there is no flash; the shell also
  // hides it when only one tab is left after what the Space can serve).
  const hasMenu = (await getSpaceTabs(slug)).length > 1;

  const space = await getWhiteLabelSpace(slug);

  const [tCommon, coherenceEnabled, memoryEnabled, counts, chatOn, callsOn] =
    await Promise.all([
      getTranslations('Common'),
      getEnableCoherence(),
      getEnableSpaceMemory(),
      getCounts(space.web3SpaceId),
      isWhiteLabelChatOn(slug),
      isWhiteLabelCallsOn(slug),
    ]);

  const rawLead = space.leadImage?.trim();
  const leadImage =
    rawLead && isSafeImageUrl(rawLead) ? rawLead : DEFAULT_SPACE_LEAD_IMAGE;
  const rawLogo = space.logoUrl?.trim();
  const logo =
    rawLogo && isSafeImageUrl(rawLogo) ? rawLogo : DEFAULT_SPACE_AVATAR_IMAGE;

  const hero = (
    <LiveSpaceHero
      spaceSlug={slug}
      title={space.title}
      description={space.description}
      logoUrl={logo}
      logoAlt={space.title}
      defaultLogoSrc={DEFAULT_SPACE_AVATAR_IMAGE}
      links={space.links}
      leadImageUrl={leadImage}
      defaultLeadImageSrc={DEFAULT_SPACE_LEAD_IMAGE}
      memberCount={counts.members}
      agreementCount={counts.agreements}
      initialScreenLayout={space.screenLayout}
      initialTheme={space.theme ?? null}
      initialEnergyEnabled={space.energyEnabled === true}
      createdOnText={<SpaceCreatedOnText createdAt={space.createdAt} />}
      membersLabel={tCommon('Members')}
      agreementsLabel={tCommon('Agreements')}
      descriptionLabel={tCommon('spaceBannerDescriptionAria', {
        title: space.title,
      })}
      revealMetaLabel={tCommon('spaceBannerRevealMeta')}
      beforeBanner={
        // A call in the Space's room: join it from above the hero, as on the
        // main app.
        callsOn ? (
          <SpaceCallJoinHeroBanner
            spaceSlug={slug}
            chatRoomId={space.chatRoomId}
            web3SpaceId={space.web3SpaceId ?? undefined}
            spaceTitle={space.title}
          />
        ) : undefined
      }
    />
  );

  const initialPaint = resolveSpaceThemePaint(
    space.theme ?? null,
    space.energyEnabled === true,
  );

  const page = (
    <div className="mt-[2px] min-w-0 md:mt-[6px]">
      <Container className="relative z-[1]">
        {hero}
        {showAuthControl ? <WhiteLabelSignOutReload /> : null}
        {children}
      </Container>
    </div>
  );

  // The main app's Focus chrome (top bar, sidebar, phone bottom bar). The
  // controls are in the top bar: a plain banner. On a host with chat, the
  // page sits beside the right-hand chat panel.
  return (
    <SpaceAccentPortalBridge>
      <SpaceThemePreviewProvider>
        <SpaceThemeDocumentStyle paint={initialPaint} />
        <SpaceThemeFrame spaceSlug={slug} initialPaint={initialPaint}>
          <WhiteLabelShell
            spaceSlug={slug}
            title={space.title}
            logoUrl={logo}
            initialScreenLayout={space.screenLayout}
            showAuthControl={showAuthControl}
            chatOn={chatOn}
            hasMenu={hasMenu}
            coherenceEnabled={coherenceEnabled}
            memoryEnabled={memoryEnabled}
          >
            {chatOn ? (
              <WhiteLabelChatPanel spaceSlug={slug} lang={lang}>
                {page}
              </WhiteLabelChatPanel>
            ) : (
              page
            )}
          </WhiteLabelShell>
        </SpaceThemeFrame>
      </SpaceThemePreviewProvider>
    </SpaceAccentPortalBridge>
  );
}
