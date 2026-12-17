import { isImageAttachment } from '../../coherence/utils/signal-video';

/** Shared Hypha mark — not a proposal upload and not a space's own banner. */
const SHARED_LEAD_PLACEHOLDER = '/placeholder/space-lead-image.webp';

/**
 * Banner for a proposal card.
 *
 * 1. The document's own lead image, when it is a real upload.
 * 2. The first image in `attachments`. New proposal images are stored there
 *    and often never copied onto `leadImage`, so a card that only reads
 *    `leadImage` shows the space banner instead of the upload.
 * 3. The hosting space banner, so a proposal with no media still has a strip.
 *
 * The shared Hypha placeholder is not a banner. Callers keep their own
 * fallback when this returns undefined.
 *
 * A lead image that is only the space banner or the shared placeholder is
 * treated as missing: the create form used to copy the space hero onto
 * `leadImage`, and the detail view already ignores that copy.
 *
 * `label` and `title` are accepted for callers that still pass them; fallback
 * is no longer limited to Invite or Quest.
 */
export function resolveInviteLeadImage({
  leadImage,
  spaceLeadImage,
  attachments,
}: {
  leadImage?: string | null;
  label?: string | null;
  title?: string | null;
  spaceLeadImage?: string | null;
  attachments?: readonly unknown[] | null;
}): string | undefined {
  const spaceImage = spaceLeadImage?.trim() ?? '';
  const own = ownLeadImage(leadImage, spaceImage);
  if (own) return own;

  const uploaded = firstImageAttachment(attachments, spaceImage);
  if (uploaded) return uploaded;

  return spaceImage || undefined;
}

function ownLeadImage(
  leadImage: string | null | undefined,
  spaceImage: string,
): string | undefined {
  const existing = leadImage?.trim() ?? '';
  if (!existing || existing === SHARED_LEAD_PLACEHOLDER) return undefined;
  if (spaceImage && existing === spaceImage) return undefined;
  return existing;
}

function firstImageAttachment(
  attachments: readonly unknown[] | null | undefined,
  spaceImage: string,
): string | undefined {
  if (!attachments) return undefined;
  for (const item of attachments) {
    const media = attachmentMedia(item);
    if (!media || !isImageAttachment(media.url, media.name)) continue;
    if (media.url === SHARED_LEAD_PLACEHOLDER) continue;
    if (spaceImage && media.url === spaceImage) continue;
    return media.url;
  }
  return undefined;
}

function attachmentMedia(item: unknown): { url: string; name?: string } | null {
  if (typeof item === 'string') {
    const url = item.trim();
    return url ? { url } : null;
  }
  if (!item || typeof item !== 'object' || !('url' in item)) return null;
  const url = String((item as { url?: unknown }).url ?? '').trim();
  if (!url) return null;
  const rawName = (item as { name?: unknown }).name;
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  return name ? { url, name } : { url };
}
