import { unpackDealNote } from '@hypha-platform/core/client';
import { resolveSignalVideo } from '../../coherence/utils/signal-video';

export const DEAL_CARD_PLACEHOLDER_IMAGE =
  '/placeholder/document-lead-image.webp';

/**
 * Lead media for a pipeline card: video first, then the first note image,
 * then the shared document placeholder. Same order as proposal/signal cards.
 */
export function dealCardLeadMedia(notes: string | null | undefined): {
  videoUrl: string | null;
  imageUrl: string;
} {
  const { videoUrl, images } = unpackDealNote(notes);
  const trimmedVideo = videoUrl?.trim() || '';
  return {
    videoUrl: resolveSignalVideo(trimmedVideo) ? trimmedVideo : null,
    imageUrl: images[0]?.url?.trim() || DEAL_CARD_PLACEHOLDER_IMAGE,
  };
}
