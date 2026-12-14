'use client';

import {
  Skeleton,
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from '@hypha-platform/ui';
import { Image } from '@hypha-platform/ui';
import { PersonLabel } from '../../people/components/person-label';
import { type Creator } from '../../people/components/person-label';
import { type BadgeItem, BadgesList } from '@hypha-platform/ui';
import {
  cn,
  LOCAL_DATE_SHORT_FORMAT_OPTIONS,
  stripMarkdown,
} from '@hypha-platform/ui-utils';
import {
  DocumentStatus,
  stripHyphaInvestmentFormMarker,
  useEvents,
} from '@hypha-platform/core/client';
import { stripExchangeDetailsBlock } from '../utils/strip-exchange-details-block';
import { stripEnergyProposalMarker } from '../utils/energy-proposal-markers';
import {
  resolveSignalVideo,
  signalVideoPoster,
} from '../../coherence/utils/signal-video';
import React from 'react';
import { useFormatter, useTranslations } from 'next-intl';

const DOCUMENT_PLACEHOLDER_IMAGE = '/placeholder/document-lead-image.webp';

interface Document {
  id?: number;
  title?: string;
  description?: string;
  createdAt?: Date;
  status?: DocumentStatus;
  videoUrl?: string | null;
}

interface DocumentCardProps {
  isLoading: boolean;
  leadImage?: string;
  videoUrl?: string | null;
  creator?: Creator;
  badges?: BadgeItem[];
  interactions?: React.ReactNode;
  layout?: 'list' | 'cards';
}

function DocumentLeadMedia({
  title,
  leadImage,
  videoUrl,
  width,
  height,
  className,
  variant,
}: {
  title?: string;
  leadImage?: string;
  videoUrl?: string | null;
  width: number;
  height: number;
  className?: string;
  /** Card grid: full-width 16:9 / 4:3. List: compact 16:9 thumb on the right. */
  variant: 'card' | 'list';
}) {
  const video = resolveSignalVideo(videoUrl);
  if (video) {
    // Static poster — fills the frame with object-cover (no letterboxed iframe)
    // and keeps the card the sole click/keyboard target.
    const poster = signalVideoPoster(video);
    return (
      <div
        className={cn(
          'relative aspect-video w-full overflow-hidden bg-black',
          className,
        )}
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
        ) : video.kind === 'file' ? (
          <video
            src={video.src}
            muted
            playsInline
            preload="metadata"
            className="absolute inset-0 h-full w-full object-cover"
            aria-hidden
          />
        ) : (
          <div className="absolute inset-0 bg-neutral-3" />
        )}
      </div>
    );
  }
  if (variant === 'card') {
    return (
      <Image
        className={cn('aspect-[4/3] w-full object-cover', className)}
        src={leadImage || DOCUMENT_PLACEHOLDER_IMAGE}
        alt={title || ''}
        width={width}
        height={Math.round((width * 3) / 4)}
      />
    );
  }
  // List: 16:9 frame matching video thumbs (text left, media right).
  return (
    <Image
      className={cn('aspect-video w-full object-cover', className)}
      src={leadImage || DOCUMENT_PLACEHOLDER_IMAGE}
      alt={title || ''}
      width={width}
      height={height}
    />
  );
}

function stripHtmlComments(text: string): string {
  let result = text;
  for (;;) {
    const start = result.indexOf('<!--');
    if (start === -1) break;
    const end = result.indexOf('-->', start + 4);
    if (end === -1) {
      result = result.slice(0, start);
      break;
    }
    result = result.slice(0, start) + result.slice(end + 3);
  }
  return result;
}

/**
 * MDX comments (`{/* … *\/}`) are invisible when the description is rendered
 * via `<Markdown>` on the proposal detail page, but the card preview shows the
 * description as plain text via `stripMarkdown(stripDescription(...))`, which
 * leaves the literal `{/* … *\/}` syntax visible. We embed structured markers
 * with this syntax (e.g. `buildExchangeDepositEscrowMarker`) so they need to
 * be removed from the card preview too.
 */
function stripMdxComments(text: string): string {
  let result = text;
  for (;;) {
    const start = result.indexOf('{/*');
    if (start === -1) break;
    const end = result.indexOf('*/}', start + 3);
    if (end === -1) {
      result = result.slice(0, start);
      break;
    }
    result = result.slice(0, start) + result.slice(end + 3);
  }
  return result;
}

function stripDescription(description: string): string {
  if (!description) return '';
  // Strip investment marker before markdown — markdown can mangle `__` delimiters.
  const withoutInvestmentMarker = stripHyphaInvestmentFormMarker(description);
  // Exchange proposals embed a block of structured details between
  // `<!-- exchange-details:start -->` / `<!-- exchange-details:end -->`. The
  // content between those markers is plain markdown (wallet addresses, leg
  // tables) so `stripHtmlComments` alone leaves it on the card preview. Drop
  // the whole block so the card only shows the user-written description.
  const withoutExchangeDetails = stripExchangeDetailsBlock(
    withoutInvestmentMarker,
    { replaceWith: '\n' },
  );
  // Energy proposals embed a `__hypha_energy_proposal__ … __end…__` JSON marker
  // that markdown renders as bold text + raw JSON on the card preview. Strip it
  // so the card shows only the user-authored description.
  const withoutEnergyMarker = stripEnergyProposalMarker(withoutExchangeDetails);
  return stripMdxComments(stripHtmlComments(withoutEnergyMarker))
    .replace(/\\([\[\]\(\)\{\}])/g, '$1')
    .replace(/&#x([0-9A-Fa-f]+);/gi, (full, hex) => {
      const codePoint = Number.parseInt(hex, 16);
      if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff)
        return full;
      return String.fromCodePoint(codePoint);
    })
    .replace(/&#(\d+);/g, (full, dec) => {
      const codePoint = Number.parseInt(dec, 10);
      if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff)
        return full;
      return String.fromCodePoint(codePoint);
    })
    .trim();
}

/** List-row media sits on the right — wide enough to read as a clip, not an icon. */
const LIST_THUMB_WIDTH_PX = 144;
const LIST_THUMB_HEIGHT_PX = 81;

export const DocumentCard: React.FC<DocumentCardProps & Document> = ({
  id: documentId,
  title,
  description,
  isLoading,
  leadImage,
  videoUrl,
  creator,
  badges,
  interactions,
  createdAt,
  status,
  layout = 'cards',
}) => {
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const formatDateTime = (date: string | number | Date) => {
    const parsedDate = date instanceof Date ? date : new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
      return '';
    }

    return format.dateTime(parsedDate, LOCAL_DATE_SHORT_FORMAT_OPTIONS);
  };
  const type = React.useMemo(() => {
    switch (status) {
      case 'accepted':
        return 'executeProposal';
      case 'rejected':
        return 'rejectProposal';
      default:
        return undefined;
    }
  }, [status]);
  const { events, isLoadingEvents } = useEvents({
    type,
    referenceEntity: 'document',
    referenceId: documentId,
  });
  const event = !isLoadingEvents && events instanceof Array ? events[0] : null;
  const dateLabel =
    type === 'executeProposal' && event
      ? tCommon('acceptedOn', { date: formatDateTime(event.createdAt) })
      : type === 'rejectProposal' && event
      ? tCommon('rejectedOn', { date: formatDateTime(event.createdAt) })
      : !type && createdAt
      ? tCommon('createdOn', { date: formatDateTime(createdAt) })
      : null;
  const descriptionPreview = description
    ? stripMarkdown(stripDescription(description), {
        orderedListMarkers: false,
        unorderedListMarkers: false,
      })
    : '';

  if (layout === 'list') {
    return (
      <Card
        className={cn(
          'craft-card-interactive group flex h-full w-full flex-col gap-3 p-3 sm:flex-row sm:items-center',
        )}
        data-document-layout="list"
      >
        {/* Text leads; media sits on the right like a proposal brief. */}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {(badges?.length ?? 0) > 0 || isLoading ? (
            <BadgesList
              isLoading={isLoading}
              badges={(badges ?? []).slice(0, 2)}
            />
          ) : null}
          <Skeleton width="160px" height="18px" loading={isLoading}>
            <CardTitle className="line-clamp-2 text-2 font-medium tracking-tight sm:line-clamp-1">
              {title}
            </CardTitle>
          </Skeleton>
          <PersonLabel isLoading={isLoading} creator={creator} />
          {descriptionPreview ? (
            <Skeleton width="200px" height="16px" loading={isLoading}>
              <p className="craft-meta line-clamp-1 w-full">
                {descriptionPreview}
              </p>
            </Skeleton>
          ) : null}
          {dateLabel || isLoading || isLoadingEvents ? (
            <Skeleton
              width="140px"
              height="16px"
              loading={isLoading || isLoadingEvents}
            >
              {dateLabel ? (
                <p className="craft-meta m-0">{dateLabel}</p>
              ) : null}
            </Skeleton>
          ) : null}
        </div>
        <Skeleton
          loading={isLoading}
          className="w-full shrink-0 overflow-hidden rounded-none sm:w-36"
          height={`${LIST_THUMB_HEIGHT_PX}px`}
          width={`${LIST_THUMB_WIDTH_PX}px`}
        >
          <DocumentLeadMedia
            title={title}
            leadImage={leadImage}
            videoUrl={videoUrl}
            width={LIST_THUMB_WIDTH_PX}
            height={LIST_THUMB_HEIGHT_PX}
            variant="list"
            className="w-full rounded-none sm:w-36"
          />
        </Skeleton>
        {interactions ? (
          <div className="flex w-full shrink-0 items-center sm:w-auto sm:self-center [&_button]:h-8 [&_button]:w-full sm:[&_button]:w-auto">
            {interactions}
          </div>
        ) : null}
      </Card>
    );
  }

  return (
    <Card
      className={cn('craft-card-interactive group flex h-full w-full flex-col')}
      data-document-layout="cards"
    >
      <CardHeader className="flex-shrink-0 overflow-hidden rounded-none p-0">
        <Skeleton
          loading={isLoading}
          className="min-w-full"
          width="250px"
          height="140px"
        >
          <DocumentLeadMedia
            title={title}
            leadImage={leadImage}
            videoUrl={videoUrl}
            width={250}
            height={140}
            variant="card"
            className="rounded-none"
          />
        </Skeleton>
      </CardHeader>
      <CardContent className="relative flex flex-1 flex-col gap-1.5 p-3 pt-2.5">
        <div className="craft-dense-stack min-w-0 items-start">
          {(badges?.length ?? 0) > 0 || isLoading ? (
            <BadgesList
              isLoading={isLoading}
              badges={(badges ?? []).slice(0, 2)}
            />
          ) : null}
          <Skeleton
            className="min-w-full"
            width="120px"
            height="18px"
            loading={isLoading}
          >
            <CardTitle className="line-clamp-2 text-3 font-medium tracking-tight">
              {title}
            </CardTitle>
          </Skeleton>
          <PersonLabel isLoading={isLoading} creator={creator} />
        </div>
        <div className="min-h-4">
          {descriptionPreview ? (
            <Skeleton
              className="min-w-full"
              width="200px"
              height="16px"
              loading={isLoading}
            >
              <p className="craft-meta line-clamp-1 w-full">
                {descriptionPreview}
              </p>
            </Skeleton>
          ) : null}
        </div>
        <div className="craft-meta min-h-4">
          <Skeleton
            className="min-w-full"
            width="160px"
            height="16px"
            loading={isLoading || isLoadingEvents}
          >
            {dateLabel}
          </Skeleton>
        </div>
        {interactions ? (
          <div className="mt-auto pt-2 [&_button]:h-8 [&_button]:max-h-8 [&_button]:w-full">
            {interactions}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};
