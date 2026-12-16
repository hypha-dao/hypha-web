import { unpackDealNote } from '@hypha-platform/core/client';
import { DEFAULT_SPACE_LEAD_IMAGE } from '@hypha-platform/core/network-directory';
import { resolveSignalVideo } from '../../coherence/utils/signal-video';

/** Fallback when the space has no banner of its own. */
export const DEAL_CARD_PLACEHOLDER_IMAGE = DEFAULT_SPACE_LEAD_IMAGE;

/**
 * Lead media for a pipeline card: video first, then the first note image,
 * then the space banner (or the shared space placeholder).
 */
export function dealCardLeadMedia(
  notes: string | null | undefined,
  spaceLeadImage?: string | null,
): {
  videoUrl: string | null;
  imageUrl: string;
} {
  const { videoUrl, images } = unpackDealNote(notes);
  const trimmedVideo = videoUrl?.trim() || '';
  const spaceImage = spaceLeadImage?.trim() || '';
  return {
    videoUrl: resolveSignalVideo(trimmedVideo) ? trimmedVideo : null,
    imageUrl:
      images[0]?.url?.trim() || spaceImage || DEAL_CARD_PLACEHOLDER_IMAGE,
  };
}
