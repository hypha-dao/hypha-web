import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { routing } from '@hypha-platform/i18n';
import {
  SpaceAccentPortalBridge,
  SpaceCreatedOnText,
  isSafeImageUrl,
} from '@hypha-platform/epics';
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
import { WhiteLabelHeaderControls } from '@web/components/white-label/header-controls';
import { WhiteLabelSignOutReload } from '@web/components/white-label/auth-control';
import { WhiteLabelSectionNav } from '@web/components/white-label/section-nav';
import { WhiteLabelHostShell } from '@web/components/white-label/host-shell';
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
 * Space frame of the white-label tree: hero and section menu only. No
 * settings, subscription, call banner, membership CTA or aside panel.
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

  // One tab shown (a client's list, or what the Space leaves) shows no bar
  // (decided here for a one-item list, so there is no flash; the bar also hides
  // itself when only one tab is left after what the Space can serve).
  const showTabBar = (await getSpaceTabs(slug)).length > 1;

  const space = await getWhiteLabelSpace(slug);

  const [tCommon, coherenceEnabled, memoryEnabled, counts] = await Promise.all([
    getTranslations('Common'),
    getEnableCoherence(),
    getEnableSpaceMemory(),
    getCounts(space.web3SpaceId),
  ]);

  const rawLead = space.leadImage?.trim();
  const leadImage =
    rawLead && isSafeImageUrl(rawLead) ? rawLead : DEFAULT_SPACE_LEAD_IMAGE;
  const rawLogo = space.logoUrl?.trim();
  const logo =
    rawLogo && isSafeImageUrl(rawLogo) ? rawLogo : DEFAULT_SPACE_AVATAR_IMAGE;

  const isHost = requestHeaders.get(WL_MODE_HEADER) === 'host';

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
      // The frame's language control sits inside the banner, in its own column
      // next to the title (no offsets, no padding for room). A host has its
      // controls in the top bar: a plain banner.
      headerTrailing={isHost ? undefined : <WhiteLabelHeaderControls />}
      createdOnText={<SpaceCreatedOnText createdAt={space.createdAt} />}
      membersLabel={tCommon('Members')}
      agreementsLabel={tCommon('Agreements')}
      descriptionLabel={tCommon('spaceBannerDescriptionAria', {
        title: space.title,
      })}
      revealMetaLabel={tCommon('spaceBannerRevealMeta')}
    />
  );

  // A host: the main app's Focus chrome (top bar, sidebar, phone bottom bar)
  // replaces the tab row. The frame keeps its bare view.
  if (isHost) {
    return (
      <SpaceAccentPortalBridge>
        <WhiteLabelHostShell
          spaceSlug={slug}
          title={space.title}
          logoUrl={logo}
          initialScreenLayout={space.screenLayout}
          showAuthControl={showAuthControl}
          hasMenu={showTabBar}
          coherenceEnabled={coherenceEnabled}
          memoryEnabled={memoryEnabled}
        >
          <div className="mt-[2px] min-w-0 md:mt-[6px]">
            <Container className="relative z-[1]">
              {hero}
              {showAuthControl ? <WhiteLabelSignOutReload /> : null}
              {children}
            </Container>
          </div>
        </WhiteLabelHostShell>
      </SpaceAccentPortalBridge>
    );
  }

  return (
    <SpaceAccentPortalBridge>
      <div className="flex w-full min-w-0">
        <div className="mt-[2px] min-w-0 flex-1 md:mt-[6px]">
          <Container className="relative z-[1]">
            {hero}
            {showTabBar ? (
              <div className="w-full min-w-0">
                <WhiteLabelSectionNav
                  spaceSlug={slug}
                  coherenceEnabled={coherenceEnabled}
                  memoryEnabled={memoryEnabled}
                />
              </div>
            ) : null}
            {showAuthControl ? <WhiteLabelSignOutReload /> : null}
            {children}
          </Container>
        </div>
      </div>
    </SpaceAccentPortalBridge>
  );
}
