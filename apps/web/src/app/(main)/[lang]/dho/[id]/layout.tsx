import { getImageProps } from 'next/image';
// One module per import, not the `@hypha-platform/epics` index: a server file
// that imports the index makes every browser module the index re-exports part
// of this layout's first load.
import { SpaceCallJoinHeroBanner } from '@hypha-platform/epics/space-call-join-hero-banner';
import { SpaceModeLabel } from '@hypha-platform/epics/space-mode-label';
import { SpaceSettingsButton } from '@hypha-platform/epics/space-settings-button';
import { SpaceMemberInviteButton } from '@hypha-platform/epics/space-member-invite-button';
import { SubscriptionBadge } from '@hypha-platform/epics/subscription-badge';
import { SpaceAccentPortalBridge } from '@hypha-platform/epics/space-accent-portal';
import {
  SpaceThemeDocumentStyle,
  SpaceThemeFrame,
} from '@hypha-platform/epics/space-theme-frame';
import { SpaceThemePreviewProvider } from '@hypha-platform/epics/space-theme-preview';
import { SpaceCreatedOnText } from '@hypha-platform/epics/formatted-local-date-time';
import { isLikelyGifSrc } from '@hypha-platform/epics/optimize-remote-image';
import { isSafeImageUrl } from '@hypha-platform/epics/safe-image-url';
import {
  SPACE_BANNER_IMAGE_QUALITY,
  SPACE_BANNER_IMAGE_SIZES,
} from '@hypha-platform/epics/space-banner-image';
import '../../_shared/space-accent.css';
import { Locale } from '@hypha-platform/i18n';
import { getSpaceShell } from '@web/lib/space-shell';
import {
  attachEnergyEnabled,
  connectionFor,
} from '@hypha-platform/core/server';
import { spaceScreenShowsBanner } from '@hypha-platform/core/space/screen-layout';
import { resolveSpaceThemePaint } from '@hypha-platform/core/space/theme';
import {
  DEFAULT_SPACE_AVATAR_IMAGE,
  DEFAULT_SPACE_LEAD_IMAGE,
} from '@hypha-platform/core/client';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Container } from '@hypha-platform/ui';
import { LiveSpaceHeroBanner } from './_components/live-space-hero-with-counts';
import { DhoStickySpaceChrome } from './_components/dho-sticky-space-chrome';
import { SpaceMainNav } from './_components/space-main-nav';
import { SpaceActivityGatedBanners } from './_components/space-activity-gated-banners';
import { SpaceMembershipCtaUnderHero } from './_components/space-membership-cta-under-hero';
import { SpaceBootBrandSync } from '@web/components/space-boot-brand-sync';

function sizedHeroBannerPreload(href: string) {
  if (!href || href === DEFAULT_SPACE_LEAD_IMAGE || isLikelyGifSrc(href)) {
    return null;
  }
  try {
    const { props } = getImageProps({
      src: href,
      alt: '',
      width: 1280,
      height: 480,
      sizes: SPACE_BANNER_IMAGE_SIZES,
      quality: SPACE_BANNER_IMAGE_QUALITY,
    });
    return (
      <link
        rel="preload"
        as="image"
        href={props.src}
        imageSrcSet={props.srcSet}
        imageSizes={props.sizes}
        fetchPriority="high"
      />
    );
  } catch (error) {
    console.error('Failed to build sized hero banner preload:', error);
    return null;
  }
}

export default async function DhoLayout({
  aside,
  children,
  tab,
  params,
}: {
  aside: React.ReactNode;
  children: React.ReactNode;
  tab: React.ReactNode;
  // Next 16 checks layout params against `string`; narrow below.
  params: Promise<{ id: string; lang: string }>;
}) {
  const { id: daoSlug, lang: rawLang } = await params;
  const lang = rawLang as Locale;
  const tCommon = await getTranslations('Common');

  const spaceFromDb = await getSpaceShell(daoSlug);
  if (!spaceFromDb) {
    return notFound();
  }
  const [spaceWithEnergy] = await attachEnergyEnabled([spaceFromDb], {
    db: connectionFor({
      actor: { kind: 'service', name: 'space-shell' },
    }),
  });
  const energyEnabled = spaceWithEnergy?.energyEnabled === true;
  const initialPaint = resolveSpaceThemePaint(
    spaceFromDb.theme ?? null,
    energyEnabled,
  );

  const web3SpaceId =
    typeof spaceFromDb.web3SpaceId === 'number'
      ? spaceFromDb.web3SpaceId
      : undefined;
  const spaceFlags = spaceFromDb.flags ?? [];

  const rawLead = spaceFromDb.leadImage?.trim();
  const heroBannerImageHref =
    rawLead && isSafeImageUrl(rawLead) ? rawLead : DEFAULT_SPACE_LEAD_IMAGE;

  const rawLogo = spaceFromDb.logoUrl?.trim();
  const accentLogoHref =
    rawLogo && isSafeImageUrl(rawLogo) ? rawLogo : DEFAULT_SPACE_AVATAR_IMAGE;

  // Member count is not archive state. A space that was just created has no
  // indexed members yet, and that was painting the Archived badge until reload.
  const compactBannerSpaceArchived = spaceFlags.includes('archived');
  const showSpaceBanner = spaceScreenShowsBanner(spaceFromDb.screenLayout);

  return (
    <SpaceAccentPortalBridge>
      <SpaceThemePreviewProvider>
        <SpaceThemeDocumentStyle paint={initialPaint} />
        {/*
        Same side inset as the wallet: `Container` centers the space and caps
        its width. The ground stays on the full column, behind that inset.
      */}
        <SpaceThemeFrame
          className="flex w-full min-w-0"
          spaceSlug={daoSlug}
          initialPaint={initialPaint}
        >
          {/*
          `--hypha-space-scroll-hold` is set for the length of an in-space
          screen change. Min-height keeps the scrollport from clamping to the
          cover while the tab slot is a short loading skeleton. Padding on the
          flex scrollport does not extend scrollHeight.
        */}
          <div
            data-space-scroll-hold=""
            className="mt-[2px] min-w-0 flex-1 md:mt-[6px]"
            style={{ minHeight: 'var(--hypha-space-scroll-hold, 0px)' }}
          >
            {/*
            size=xl: at lg (tablet dual-column) use the 1200 cap instead of
            820 — side margins were eating the rail and clipping cards. xl+
            stays 1200 (same as default md), so desktop is unchanged.
          */}
            <Container size="xl" className="relative z-[1]">
              <SpaceBootBrandSync
                slug={daoSlug}
                title={spaceFromDb.title}
                logoUrl={accentLogoHref}
              />
              {/* React 19+: link rel="preload" is hoisted to document head.
                Sized /_next/image URL only — never the UploadThing original. */}
              {showSpaceBanner
                ? sizedHeroBannerPreload(heroBannerImageHref)
                : null}
              <DhoStickySpaceChrome
                showBanner={showSpaceBanner}
                initialScreenLayout={spaceFromDb.screenLayout}
                title={spaceFromDb.title}
                logoUrl={accentLogoHref}
                logoAlt={spaceFromDb.title}
                defaultLogoSrc={DEFAULT_SPACE_AVATAR_IMAGE}
                actionsSlot={
                  <>
                    <div className="me-3 flex items-center gap-2">
                      <SpaceMemberInviteButton
                        spaceSlug={daoSlug}
                        lang={lang}
                        web3SpaceId={web3SpaceId}
                        variant="chrome"
                      />
                      <SpaceSettingsButton
                        lang={lang}
                        spaceSlug={daoSlug}
                        variant="chrome"
                      />
                    </div>
                    <div className="flex items-center gap-2 empty:hidden">
                      {web3SpaceId !== undefined && (
                        <SubscriptionBadge
                          web3SpaceId={web3SpaceId}
                          className="rounded-none"
                        />
                      )}
                      <SpaceModeLabel
                        web3SpaceId={web3SpaceId}
                        isSandbox={spaceFlags.includes('sandbox')}
                        isDemo={spaceFlags.includes('demo')}
                        isArchived={compactBannerSpaceArchived}
                        lang={lang}
                        spaceSlug={daoSlug}
                        className={
                          compactBannerSpaceArchived
                            ? '[&_.border-error-8]:rounded-none [&_.border-error-8]:border-error-8! [&_.border-error-8]:bg-transparent [&_.border-error-8]:text-foreground [&_.border-error-8]:hover:border-error-9! [&_.border-error-8]:hover:bg-transparent'
                            : '[&_.border-accent-8]:rounded-none [&_.border-accent-8]:border-accent-8! [&_.border-accent-8]:bg-transparent [&_.border-accent-8]:text-foreground [&_.border-accent-8]:hover:border-accent-9! [&_.border-accent-8]:hover:bg-transparent'
                        }
                      />
                    </div>
                  </>
                }
                banner={
                  <LiveSpaceHeroBanner
                    showBanner={showSpaceBanner}
                    initialScreenLayout={spaceFromDb.screenLayout}
                    web3SpaceId={spaceFromDb.web3SpaceId}
                    spaceSlug={daoSlug}
                    title={spaceFromDb.title}
                    description={spaceFromDb.description}
                    logoUrl={accentLogoHref}
                    logoAlt={spaceFromDb.title}
                    defaultLogoSrc={DEFAULT_SPACE_AVATAR_IMAGE}
                    links={spaceFromDb.links}
                    leadImageUrl={heroBannerImageHref}
                    defaultLeadImageSrc={DEFAULT_SPACE_LEAD_IMAGE}
                    initialTheme={spaceFromDb.theme ?? null}
                    initialEnergyEnabled={energyEnabled}
                    memberCount={null}
                    agreementCount={null}
                    createdOnText={
                      <SpaceCreatedOnText createdAt={spaceFromDb.createdAt} />
                    }
                    membersLabel={tCommon('Members')}
                    agreementsLabel={tCommon('Agreements')}
                    descriptionLabel={tCommon('spaceBannerDescriptionAria', {
                      title: spaceFromDb.title,
                    })}
                    revealMetaLabel={tCommon('spaceBannerRevealMeta')}
                    footerTrailing={
                      <>
                        <SpaceMemberInviteButton
                          spaceSlug={daoSlug}
                          lang={lang}
                          web3SpaceId={web3SpaceId}
                          variant="hero"
                        />
                        <SpaceSettingsButton
                          lang={lang}
                          spaceSlug={daoSlug}
                          variant="hero"
                          className="me-3"
                        />
                        {web3SpaceId !== undefined && (
                          <SubscriptionBadge
                            web3SpaceId={web3SpaceId}
                            onHeroBackground
                            className="h-auto min-w-0 max-w-full whitespace-normal rounded-none"
                          />
                        )}
                        <SpaceModeLabel
                          web3SpaceId={web3SpaceId}
                          isSandbox={spaceFlags.includes('sandbox')}
                          isDemo={spaceFlags.includes('demo')}
                          isArchived={compactBannerSpaceArchived}
                          lang={lang}
                          spaceSlug={daoSlug}
                          onHeroBackground
                          className={
                            compactBannerSpaceArchived
                              ? '[&_.border-error-8]:rounded-none [&_.border-error-8]:border-error-8! [&_.border-error-8]:bg-transparent [&_.border-error-8]:text-white [&_.border-error-8]:hover:border-error-9! [&_.border-error-8]:hover:bg-transparent'
                              : '[&_.border-accent-8]:rounded-none [&_.border-accent-8]:border-accent-8! [&_.border-accent-8]:bg-transparent [&_.border-accent-8]:text-white [&_.border-accent-8]:hover:border-accent-9! [&_.border-accent-8]:hover:bg-transparent'
                          }
                        />
                      </>
                    }
                    beforeBanner={
                      <SpaceCallJoinHeroBanner
                        spaceSlug={daoSlug}
                        chatRoomId={spaceFromDb.chatRoomId}
                        web3SpaceId={web3SpaceId}
                        spaceTitle={spaceFromDb.title}
                      />
                    }
                  />
                }
              />
              <SpaceMainNav lang={lang} id={daoSlug} />
              <div className="mt-1 flex flex-col gap-3">
                <SpaceActivityGatedBanners
                  web3SpaceId={web3SpaceId}
                  spaceDbId={spaceFromDb.id}
                  spaceSlug={daoSlug}
                  lang={lang}
                />
                {web3SpaceId !== undefined ? (
                  <SpaceMembershipCtaUnderHero
                    spaceId={spaceFromDb.id}
                    web3SpaceId={web3SpaceId}
                    spaceSlug={daoSlug}
                  />
                ) : null}
              </div>
              {tab}
              {children}
            </Container>
          </div>
          {aside}
        </SpaceThemeFrame>
      </SpaceThemePreviewProvider>
    </SpaceAccentPortalBridge>
  );
}
