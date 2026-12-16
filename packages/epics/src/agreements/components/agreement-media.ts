import { isImageAttachment } from '../../coherence/utils/signal-video';

export type AgreementMediaItem = { name: string; url: string };

export const PROPOSAL_IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif';

export const PROPOSAL_DOCUMENT_ACCEPT = `${PROPOSAL_IMAGE_ACCEPT},application/pdf,.pdf`;

export function agreementMediaItem(item: unknown): AgreementMediaItem | null {
  if (typeof File !== 'undefined' && item instanceof File) return null;
  if (typeof item === 'string') {
    const url = item.trim();
    if (!url) return null;
    return { name: url.split('/').pop() || 'attachment', url };
  }
  if (!item || typeof item !== 'object' || !('url' in item)) return null;
  const url = String((item as { url?: unknown }).url ?? '').trim();
  if (!url) return null;
  const name = String((item as { name?: unknown }).name ?? '').trim();
  return { name: name || url.split('/').pop() || 'attachment', url };
}

export function splitAgreementAttachments(items: readonly unknown[]): {
  images: AgreementMediaItem[];
  documents: AgreementMediaItem[];
} {
  const images: AgreementMediaItem[] = [];
  const documents: AgreementMediaItem[] = [];
  for (const item of items) {
    const media = agreementMediaItem(item);
    if (!media) continue;
    if (isImageAttachment(media.url, media.name)) images.push(media);
    else documents.push(media);
  }
  return { images, documents };
}
