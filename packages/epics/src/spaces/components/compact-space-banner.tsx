import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { LinkIcon } from '../../common/link-icon';
import { LinkLabel } from '../../common/link-label';
import { Avatar } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { OptimizedAvatarImage } from '../../common/optimized-avatar-image';
import { CompactSpaceBannerLead } from './compact-space-banner-lead';
import {
  isSafeExternalUrl,
  isSafeImageUrl,
  isUploadedSpaceLeadImage,
} from '../utils/safe-image-url';
import {
  parseHexColor,
  sampleBrandBannerTextTone,
  type BrandBannerCoverTone,
} from '../utils/brand-banner-text-tone';
import { APP_CHROME_SUBTLE_SQUARE_RADIUS } from '../../common/chrome-radius';

export { APP_CHROME_SUBTLE_SQUARE_RADIUS };

/** Matches PR #2165 `SpaceHeaderInsetAvatar` footprint — shared with DHO sticky chrome row */
export const COMPACT_SPACE_BANNER_AVATAR_CLASSNAME = cn(
  'h-12 w-12 shrink-0 rounded-full sm:h-14 sm:w-14',
  'ring-1 ring-white/12',
);

/** Title size on the banner — reuse on sticky; tool-sized, not marketing hero */
export const COMPACT_SPACE_BANNER_TITLE_CLASSNAME = cn(
  'text-balance text-5 font-medium tracking-[-0.03em] sm:text-6',
  '[font-family:var(--font-family-heading)]',
);

/**
 * Marks the in-flow gear / status / mode cluster. Sticky chrome measures this
 * box and must not paint a second copy while it is still showing.
 */
export const SPACE_HEADER_ACTIONS_ATTR = 'data-space-header-actions';

/** Smaller footprint for the DHO sticky space chrome row — circular logo like the hero banner */
export const STICKY_SPACE_CHROME_AVATAR_CLASSNAME = cn(
  'h-10 w-10 shrink-0 rounded-full sm:h-11 sm:w-11',
  'ring-1 ring-border/60',
);

export const STICKY_SPACE_CHROME_TITLE_CLASSNAME = cn(
  'text-balance text-4 font-medium tracking-[-0.03em] sm:text-5',
  '[font-family:var(--font-family-heading)]',
);

/** Purpose column — two-line window; longer copy scrolls inside it. */
const DESCRIPTION_SCROLL_BOX = cn(
  'w-full max-w-full min-h-0 lg:max-w-[50%]',
  'max-h-[2lh] overflow-y-auto overscroll-contain',
  'narrow-scrollbar text-2 leading-relaxed',
);

type CompactSpaceBannerCommon = {
  title: string;
  description: string | null | undefined;
  logoUrl: string | null | undefined;
  logoAlt: string;
  defaultLogoSrc: string;
  links?: string[] | null;
  leadImageUrl?: string | null;
  defaultLeadImageSrc?: string;
  /** Localized accessible name for the description region (screen readers). */
  descriptionLabel: string;
  /** Localized label for revealing secondary meta (links / stats). */
  revealMetaLabel?: string;
  footerTrailing?: React.ReactNode;
  className?: string;
  /**
   * Energy: an uploaded cover photo stays visible. With no upload, the banner
   * uses the Energy theme fill. Hypha keeps the image, including a plate
   * sampled from the avatar.
   */
  themeBanner?: boolean;
  /**
   * Brand: an uploaded cover photo stays visible. With no upload, the banner
   * uses the theme fill for the current mode.
   */
  brandBanner?: boolean;
};

export type CompactSpaceBannerWithStatsProps = CompactSpaceBannerCommon & {
  showSpaceStats?: true;
  memberCount: number | null;
  agreementCount: number | null;
  createdOnText: React.ReactNode;
  membersLabel: string;
  agreementsLabel: string;
};

export type CompactSpaceBannerProfileProps = CompactSpaceBannerCommon & {
  showSpaceStats: false;
  /** Renders before the hairline (e.g. member since, email) */
  footerLeading?: React.ReactNode;
};

export type CompactSpaceBannerProps =
  | CompactSpaceBannerWithStatsProps
  | CompactSpaceBannerProfileProps;

function isSpaceWithStats(
  p: CompactSpaceBannerProps,
): p is CompactSpaceBannerWithStatsProps {
  return p.showSpaceStats !== false;
}

export function CompactSpaceBanner(props: CompactSpaceBannerProps) {
  const {
    title,
    description,
    logoUrl,
    logoAlt,
    defaultLogoSrc,
    links,
    leadImageUrl,
    defaultLeadImageSrc,
    descriptionLabel,
    revealMetaLabel = 'Details',
    footerTrailing,
    className,
    themeBanner = false,
    brandBanner = false,
  } = props;
  const showSpaceStats = isSpaceWithStats(props);
  const footerLeading = !showSpaceStats
    ? (props as CompactSpaceBannerProfileProps).footerLeading
    : undefined;
  const memberCount = showSpaceStats ? props.memberCount : null;
  const agreementCount = showSpaceStats ? props.agreementCount : null;
  const createdOnText = showSpaceStats ? props.createdOnText : '';
  const membersLabel = showSpaceStats ? props.membersLabel : '';
  const agreementsLabel = showSpaceStats ? props.agreementsLabel : '';
  const [metaExpanded, setMetaExpanded] = React.useState(false);
  const textureSrc = (() => {
    const lead = leadImageUrl?.trim();
    const fallback = defaultLeadImageSrc?.trim() ?? '';
    if (lead && isSafeImageUrl(lead)) return lead;
    if (fallback && isSafeImageUrl(fallback)) return fallback;
    return '';
  })();
  const uploadedLead = isUploadedSpaceLeadImage(
    leadImageUrl,
    defaultLeadImageSrc,
  );
  const [leadFailed, setLeadFailed] = React.useState(false);
  React.useEffect(() => {
    setLeadFailed(false);
  }, [textureSrc]);
  const brandThemeFill = brandBanner && !uploadedLead;
  const energyThemeFill = themeBanner && (!uploadedLead || leadFailed);
  const showLeadPhoto =
    Boolean(textureSrc) && !energyThemeFill && !brandThemeFill;
  const brandPhoto = brandBanner && showLeadPhoto;
  const sectionRef = React.useRef<HTMLElement>(null);
  const [brandPhotoTone, setBrandPhotoTone] =
    React.useState<BrandBannerCoverTone | null>(null);

  React.useEffect(() => {
    if (!brandPhoto || !textureSrc) {
      setBrandPhotoTone(null);
      return;
    }
    let cancelled = false;
    const inkRaw = sectionRef.current
      ? getComputedStyle(sectionRef.current)
          .getPropertyValue('--space-theme-ink')
          .trim()
      : '';
    const ink = parseHexColor(inkRaw) ?? undefined;
    void sampleBrandBannerTextTone(textureSrc, ink ?? undefined).then(
      (tone) => {
        if (!cancelled) setBrandPhotoTone(tone);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [brandPhoto, textureSrc]);

  const safeLinks =
    links?.filter((l) => typeof l === 'string' && isSafeExternalUrl(l)) ?? [];

  const safeLogoSrc = (() => {
    const candidate = logoUrl?.trim();
    if (candidate && isSafeImageUrl(candidate)) return candidate;
    return isSafeImageUrl(defaultLogoSrc) ? defaultLogoSrc : '';
  })();

  const hasSecondaryMeta =
    safeLinks.length > 0 || Boolean(footerLeading) || showSpaceStats;
  const hasFooterStrip = hasSecondaryMeta || Boolean(footerTrailing);

  const secondaryMeta = (
    <>
      {safeLinks.length > 0 ? (
        <div className="flex min-w-0 max-w-full flex-wrap gap-x-5 gap-y-2">
          {safeLinks.map((link, index) => (
            <a
              key={`${link}_${index}`}
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-1 text-white/65 hover:text-white/90"
            >
              <span className="shrink-0 text-white/65 [&_svg]:h-3.5 [&_svg]:w-3.5">
                <LinkIcon url={link} />
              </span>
              <LinkLabel
                url={link}
                className="min-w-0 truncate underline-offset-4 hover:underline"
              />
            </a>
          ))}
        </div>
      ) : null}

      {footerLeading || showSpaceStats ? (
        <div className="flex min-w-0 flex-1 flex-row flex-wrap items-center gap-x-2.5 gap-y-1 text-1 text-white/60 [text-shadow:0_1px_2px_rgba(0,0,0,0.45)]">
          {footerLeading ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {footerLeading}
            </div>
          ) : null}
          {footerLeading && showSpaceStats ? (
            <span className="hidden text-white/30 sm:inline" aria-hidden>
              ·
            </span>
          ) : null}
          {showSpaceStats ? (
            <>
              <span className="inline-flex items-baseline gap-1">
                <span className="tabular-nums text-white/75">
                  {memberCount ?? '—'}
                </span>{' '}
                <span className="text-white/50">{membersLabel}</span>
              </span>
              <span className="text-white/25" aria-hidden>
                ·
              </span>
              <span className="inline-flex items-baseline gap-1">
                <span className="tabular-nums text-white/75">
                  {agreementCount ?? '—'}
                </span>{' '}
                <span className="text-white/50">{agreementsLabel}</span>
              </span>
              <span className="hidden text-white/30 md:inline" aria-hidden>
                ·
              </span>
              <span className="text-white/50 max-md:hidden">
                {createdOnText}
              </span>
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );

  return (
    <section
      ref={sectionRef}
      className={cn(
        /*
         * Light paper: the cover ends at its own edge, then #fbfaf8. A border
         * reads as a pasted card; a bottom fade washes the action row. Dark
         * ground already hides the hairline, so keep that frame only.
         */
        'group/hero relative overflow-hidden rounded-none border-0 shadow-none',
        'dark:border dark:border-border/70',
        /* Bottom breathing room lives on the footer strip so metadata + badges center between hairline and card edge */
        'px-4 pt-4 pb-0 md:px-6 md:pt-5',
        className,
      )}
      aria-label={title}
      data-space-banner={
        brandThemeFill
          ? 'theme'
          : brandBanner && showLeadPhoto
          ? 'photo'
          : undefined
      }
      data-space-banner-tone={
        brandPhoto && brandPhotoTone ? brandPhotoTone : undefined
      }
    >
      {/* Lead image — next/image with sized srcset; overlays unchanged */}
      {energyThemeFill ? (
        <div
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--space-theme-accent) 58%, var(--space-theme-ink))',
          }}
          aria-hidden
        />
      ) : brandThemeFill ? (
        <div
          className="pointer-events-none absolute inset-0 z-0"
          data-space-theme-banner-fill=""
          aria-hidden
        />
      ) : showLeadPhoto ? (
        <>
          <CompactSpaceBannerLead
            src={textureSrc}
            plain={brandBanner}
            onError={() => setLeadFailed(true)}
          />
        </>
      ) : (
        <>
          <div
            className="pointer-events-none absolute inset-0 bg-neutral-3 dark:bg-neutral-2"
            aria-hidden
          />
        </>
      )}
      <div className="relative z-10 flex flex-col gap-3.5 md:gap-4">
        {/*
          Identity row: left-aligned; vertically centered in the lead plate
          (not horizontally centered). Links live in progressive disclosure.
        */}
        <div className="flex min-h-[5.5rem] flex-col justify-center md:min-h-[6.5rem]">
          <div className="flex flex-wrap items-center gap-3 md:gap-4">
            <Avatar className={COMPACT_SPACE_BANNER_AVATAR_CLASSNAME}>
              <OptimizedAvatarImage
                src={safeLogoSrc}
                alt={logoAlt}
                pixelSize={56}
                priority
                className="object-cover"
              />
            </Avatar>

            <div className="min-w-0 flex-1 basis-[16rem] space-y-1.5 md:space-y-2">
              <h1
                className={cn(
                  COMPACT_SPACE_BANNER_TITLE_CLASSNAME,
                  'text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]',
                )}
              >
                {title}
              </h1>
            </div>
          </div>
        </div>

        {/* Same horizontal origin as avatar — not nested in title column */}
        {description ? (
          <div
            role="region"
            aria-label={descriptionLabel}
            tabIndex={0}
            className={cn(
              DESCRIPTION_SCROLL_BOX,
              'outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
            )}
          >
            <p className="text-pretty text-2 font-normal leading-relaxed text-white/72 [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]">
              {description}
            </p>
          </div>
        ) : null}

        {/* Secondary meta: progressive disclosure — hover (fine pointer) or expand */}
        {hasFooterStrip ? (
          <div className="flex flex-col">
            <div
              className="h-px w-full shrink-0 bg-white/10"
              role="presentation"
            />
            {/*
             * Phone and tablet: the status badge is wider than the spare
             * space beside the links, and a side-by-side row paints it on
             * top of them. Stack until lg, where the row is wide enough.
             */}
            <div className="flex flex-col gap-3 py-3 md:py-3.5 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-3">
              <div className="flex w-full min-w-0 flex-col gap-2 lg:w-auto lg:flex-1">
                {hasSecondaryMeta ? (
                  <>
                    <button
                      type="button"
                      className={cn(
                        'inline-flex w-fit items-center gap-1 text-1 font-medium text-white/70 hover:text-white/90',
                        /*
                         * Hide until hover only on fine-pointer devices. iPad is md+ but
                         * hover:none — keep the control visible so Details stays tappable.
                         */
                        '[@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:transition-opacity [@media(hover:hover)_and_(pointer:fine)]:duration-150',
                        '[@media(hover:hover)_and_(pointer:fine)]:group-hover/hero:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/hero:opacity-100',
                        metaExpanded &&
                          '[@media(hover:hover)_and_(pointer:fine)]:opacity-100',
                      )}
                      aria-expanded={metaExpanded}
                      onClick={() => setMetaExpanded((v) => !v)}
                    >
                      {revealMetaLabel}
                      <ChevronDown
                        className={cn(
                          'size-3.5 transition-transform duration-150',
                          metaExpanded && 'rotate-180',
                        )}
                        aria-hidden
                      />
                    </button>
                    <div
                      className={cn(
                        'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
                        metaExpanded
                          ? 'grid-rows-[1fr] opacity-100'
                          : 'grid-rows-[0fr] opacity-0',
                        /* Fine-pointer hover reveals without a click when collapsed */
                        !metaExpanded &&
                          '[@media(hover:hover)_and_(pointer:fine)]:group-hover/hero:grid-rows-[1fr] [@media(hover:hover)_and_(pointer:fine)]:group-hover/hero:opacity-100',
                        !metaExpanded &&
                          '[@media(hover:hover)_and_(pointer:fine)]:group-focus-within/hero:grid-rows-[1fr] [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/hero:opacity-100',
                      )}
                    >
                      <div className="min-h-0 overflow-hidden">
                        <div className="flex flex-col gap-2 pt-1">
                          {secondaryMeta}
                        </div>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>

              {footerTrailing ? (
                <div
                  {...{ [SPACE_HEADER_ACTIONS_ATTR]: '' }}
                  className="flex w-full min-w-0 max-w-full flex-wrap items-center justify-end gap-2 lg:w-auto lg:shrink-0 [&_a]:inline-flex [&_a]:max-w-full [&_a]:min-w-0 [&_a]:items-center [&_div]:inline-flex [&_div]:max-w-full [&_div]:min-w-0 [&_div]:items-center"
                >
                  {footerTrailing}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
