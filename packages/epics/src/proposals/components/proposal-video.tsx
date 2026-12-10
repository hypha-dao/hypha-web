'use client';

import { useTranslations } from 'next-intl';
import {
  resolveSignalVideo,
  signalVideoLinkProblem,
} from '../../coherence/utils/signal-video';

export function ProposalVideo({ videoUrl }: { videoUrl?: string | null }) {
  const t = useTranslations('CoherenceTab');
  const trimmed = videoUrl?.trim() ?? '';
  if (!trimmed || signalVideoLinkProblem(trimmed)) return null;
  const video = resolveSignalVideo(trimmed);
  if (!video) return null;

  if (video.kind === 'file') {
    return (
      <video
        src={video.src}
        controls
        className="max-h-72 w-full bg-black"
        data-testid="proposal-video"
      />
    );
  }

  return (
    <div
      className="relative w-full overflow-hidden bg-black pt-[56.25%]"
      data-testid="proposal-video"
    >
      <iframe
        src={video.src}
        title={t('signalFormVideo')}
        className="absolute inset-0 h-full w-full"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    </div>
  );
}
