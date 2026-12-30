'use client';

import { useParams } from 'next/navigation';
import {
  FULL_APP_EXIT_ATTR,
  useActionStatus,
  useFullAppHref,
} from '../../common/action-capabilities';
import type React from 'react';
import type { Deal, ProbabilityMatrix } from '@hypha-platform/core/client';
import {
  countryDisplayName,
  effectiveSuccessRate,
} from '@hypha-platform/core/client';
import { Image } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
  resolveSignalVideo,
  signalVideoPoster,
} from '../../coherence/utils/signal-video';
import { dealCardLeadMedia } from '../lib/deal-card-media';
import { setDealDragData } from '../utils/deal-dnd-utils';

type DealCardProps = {
  deal: Deal;
  onClick?: (deal: Deal) => void;
  draggable?: boolean;
  active?: boolean;
  probabilities?: ProbabilityMatrix;
  /** Hosting space banner — used when the deal note has no lead image. */
  spaceLeadImage?: string | null;
  /**
   * Display only: not draggable, no click, no pointer or hover styling (a
   * plain element, not a button). Default off, so the main app is unchanged.
   */
  readOnly?: boolean;
};

const priorityClass: Record<string, string> = {
  low: 'border-border/60 bg-transparent text-muted-foreground',
  medium: 'border-accent-8/70 bg-transparent text-accent-11',
  high: 'border-warning-8/70 bg-transparent text-warning-11',
  critical: 'border-error-8/70 bg-transparent text-error-11',
};

/** Banner / note-image strip. Videos use a taller 16:9 frame. */
const LEAD_IMAGE_HEIGHT_PX = 96;

function DealLeadMedia({
  videoUrl,
  imageUrl,
}: {
  videoUrl: string | null;
  imageUrl: string;
}) {
  const video = resolveSignalVideo(videoUrl);
  if (video) {
    // Static preview only — no iframe/link so the card stays the sole control
    // (and keyboard focus cannot enter an aria-hidden player).
    const poster = signalVideoPoster(video);
    return (
      <div
        className="relative aspect-video w-full overflow-hidden bg-black"
        aria-hidden
      >
        {poster ? (
          // eslint-disable-next-line @next/next/no-img-element -- external YouTube CDN poster
          <img
            src={poster}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="absolute inset-0 bg-neutral-3" />
        )}
      </div>
    );
  }
  return (
    <Image
      className="w-full object-cover"
      src={imageUrl}
      alt=""
      width={250}
      height={LEAD_IMAGE_HEIGHT_PX}
      style={{ height: LEAD_IMAGE_HEIGHT_PX }}
    />
  );
}

export function DealCard({
  deal,
  onClick,
  draggable = true,
  active = false,
  probabilities,
  spaceLeadImage,
  readOnly = false,
}: DealCardProps) {
  const format = useFormatter();
  const locale = useLocale();
  const t = useTranslations('Pipeline');
  const probability = effectiveSuccessRate(deal, probabilities);
  const weighted = (deal.value * probability) / 100;
  const isOverride = deal.successRate != null;
  const { videoUrl, imageUrl } = dealCardLeadMedia(deal.notes, spaceLeadImage);

  // Read-only: inert, unless the client opted in with `unsupportedActions:
  // 'full-app'`: then the card links to the deal in the full app (new tab).
  const dealLink = useActionStatus('deal-link');
  const fullAppHref = useFullAppHref();
  const params = useParams<{ id?: string; lang?: string }>();
  const linkHref =
    readOnly && dealLink === 'full-app' && params?.id && params?.lang
      ? fullAppHref(`/${params.lang}/dho/${params.id}/pipeline/deal/${deal.id}`)
      : null;
  const className = cn(
    readOnly && !linkHref ? 'craft-card' : 'craft-card-interactive',
    'w-full overflow-hidden p-0 text-left',
    active && 'border-foreground/35 shadow-none',
    deal.blocked && 'opacity-80',
  );
  const Root = linkHref ? 'a' : readOnly ? 'div' : 'button';
  const rootProps = linkHref
    ? {
        [FULL_APP_EXIT_ATTR]: '',
        href: linkHref,
        target: '_blank',
        rel: 'noopener noreferrer',
      }
    : readOnly
    ? {}
    : {
        type: 'button' as const,
        draggable,
        onDragStart: (event: React.DragEvent<HTMLElement>) => {
          if (!draggable) return;
          setDealDragData(event, deal.id);
        },
        onClick: () => onClick?.(deal),
      };

  return (
    <Root {...rootProps} className={className}>
      <DealLeadMedia videoUrl={videoUrl} imageUrl={imageUrl} />
      <div className="p-3">
        <div className="flex items-start justify-between gap-2">
          <span className="text-2 font-medium text-neutral-12 line-clamp-2">
            {deal.title}
          </span>
          <span
            className={cn(
              'shrink-0 rounded-none border px-1.5 py-0.5 text-[10px] uppercase shadow-none',
              priorityClass[deal.priority] ?? priorityClass.medium,
            )}
          >
            {deal.priority}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-1 text-neutral-11">
          <span>
            {deal.currency}
            {format.number(deal.value)}
          </span>
          <span>·</span>
          <span
            title={isOverride ? t('fields.successRateOverride') : undefined}
          >
            {probability}%{isOverride ? '*' : ''}
          </span>
          <span>·</span>
          <span>
            w {deal.currency}
            {format.number(weighted, { maximumFractionDigits: 0 })}
          </span>
        </div>
        {(deal.region || deal.country) && (
          <div className="mt-1 text-1 text-neutral-10">
            {[
              deal.country ? countryDisplayName(deal.country, locale) : null,
              deal.region,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        )}
        {deal.nextAction ? (
          <div className="mt-2 truncate text-1 text-neutral-11">
            → {deal.nextAction}
          </div>
        ) : null}
        {deal.blocked ? (
          <div className="mt-2 text-1 text-red-11">Blocked</div>
        ) : null}
      </div>
    </Root>
  );
}
