import { isImageAttachment, resolveSignalVideo } from './signal-video';

export const SIGNAL_IMAGE_LIMIT = 8;
export const SIGNAL_DOCUMENT_LIMIT = 8;
/** Matches `UPLOADTHING_STANDARD_MAX_BYTES` (1 GB). */
export const SIGNAL_MEDIA_MAX_BYTES = 1024 * 1024 * 1024;
export const SIGNAL_MEDIA_MAX_LABEL = '1 GB';

export const SIGNAL_IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif';

export const SIGNAL_DOCUMENT_ACCEPT =
  '.pdf,.doc,.docx,.txt,.rtf,.odt,.ppt,.pptx,.xls,.xlsx,.csv,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';

export const SIGNAL_CREATE_MEDIA_KEY = 'hypha:signal-create-media';

export type SignalMediaItem = { name: string; url: string };

export type SignalMediaDraft = {
  images: SignalMediaItem[];
  documents: SignalMediaItem[];
  videoUrl?: string;
};

const UPLOAD_BATCH = 5;

export function splitSignalMedia(input?: {
  leadImage?: string | null;
  attachments?: SignalMediaItem[] | null;
}): SignalMediaDraft {
  const attachments = input?.attachments ?? [];
  const attachedImages = attachments.filter((item) =>
    isImageAttachment(item.url, item.name),
  );
  const documents = attachments.filter(
    (item) => !isImageAttachment(item.url, item.name),
  );
  const lead = input?.leadImage?.trim();
  const images = lead
    ? [
        {
          name: lead.split('/').pop() || 'image',
          url: lead,
        },
        ...attachedImages.filter((item) => item.url !== lead),
      ]
    : attachedImages;
  return { images, documents };
}

export type SignalMediaCounts = {
  videos: number;
  images: number;
  documents: number;
};

function safeMediaUrl(url: string | null | undefined): string | null {
  const trimmed = url?.trim() ?? '';
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return null;
}

/**
 * First safe signal image, lead first. A rejected lead falls through to an
 * attachment. With none, the space banner is used. The Hypha placeholder is
 * not a banner, so callers pass only `space.leadImage`.
 */
export function signalListImage(
  input?: {
    leadImage?: string | null;
    attachments?: SignalMediaItem[] | null;
  },
  spaceBanner?: string | null,
): string | null {
  for (const image of splitSignalMedia(input).images) {
    const safe = safeMediaUrl(image.url);
    if (safe) return safe;
  }
  const banner = safeMediaUrl(spaceBanner);
  // The shared placeholder is the Hypha mark, not this space's banner.
  if (!banner || banner === '/placeholder/space-lead-image.webp') return null;
  return banner;
}

export function countSignalMedia(input?: {
  leadImage?: string | null;
  videoUrl?: string | null;
  attachments?: SignalMediaItem[] | null;
}): SignalMediaCounts {
  const { images, documents } = splitSignalMedia(input);
  return {
    videos: resolveSignalVideo(input?.videoUrl) ? 1 : 0,
    images: images.length,
    documents: documents.length,
  };
}

export function writeSignalCreateMedia(draft: SignalMediaDraft) {
  if (typeof window === 'undefined') return;
  if (
    draft.images.length === 0 &&
    draft.documents.length === 0 &&
    !draft.videoUrl?.trim()
  ) {
    window.sessionStorage.removeItem(SIGNAL_CREATE_MEDIA_KEY);
    return;
  }
  window.sessionStorage.setItem(SIGNAL_CREATE_MEDIA_KEY, JSON.stringify(draft));
}

export function takeSignalCreateMedia(): SignalMediaDraft | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(SIGNAL_CREATE_MEDIA_KEY);
  window.sessionStorage.removeItem(SIGNAL_CREATE_MEDIA_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SignalMediaDraft>;
    const images = Array.isArray(parsed.images)
      ? parsed.images.flatMap(mediaItem)
      : [];
    const documents = Array.isArray(parsed.documents)
      ? parsed.documents.flatMap(mediaItem)
      : [];
    const videoUrl =
      typeof parsed.videoUrl === 'string' ? parsed.videoUrl.trim() : '';
    if (images.length === 0 && documents.length === 0 && !videoUrl) return null;
    return { images, documents, ...(videoUrl ? { videoUrl } : {}) };
  } catch {
    return null;
  }
}

function mediaItem(value: unknown): SignalMediaItem[] {
  if (!value || typeof value !== 'object') return [];
  const name =
    'name' in value && typeof value.name === 'string' ? value.name : '';
  const url = 'url' in value && typeof value.url === 'string' ? value.url : '';
  if (!name.trim() || !url.trim()) return [];
  return [{ name: name.trim(), url: url.trim() }];
}

export function asMediaItems(
  updated: Array<string | { name?: string; url?: string }>,
): SignalMediaItem[] {
  return updated.flatMap((item) => {
    if (typeof item === 'string') {
      const name = item.split('/').pop() || item;
      return [{ name, url: item }];
    }
    if (item && typeof item.url === 'string') {
      return [
        {
          name: item.name?.trim() || item.url.split('/').pop() || item.url,
          url: item.url,
        },
      ];
    }
    return [];
  });
}

export function mergeMedia(
  current: SignalMediaItem[],
  extra: SignalMediaItem[],
  limit: number,
) {
  const seen = new Set(current.map((item) => item.url));
  const next = [...current];
  for (const item of extra) {
    if (seen.has(item.url) || next.length >= limit) continue;
    seen.add(item.url);
    next.push(item);
  }
  return next;
}

type UploadedFile = { name: string; ufsUrl?: string | null };

export async function uploadSignalFiles(
  files: File[],
  upload: (batch: File[]) => Promise<UploadedFile[] | undefined>,
): Promise<SignalMediaItem[]> {
  const saved: SignalMediaItem[] = [];
  for (let index = 0; index < files.length; index += UPLOAD_BATCH) {
    const batch = files.slice(index, index + UPLOAD_BATCH);
    const uploaded = await upload(batch);
    if (!uploaded || uploaded.length !== batch.length) {
      throw new Error('upload');
    }
    for (const item of uploaded) {
      const url = item.ufsUrl?.trim();
      if (!url) throw new Error('upload');
      saved.push({ name: item.name, url });
    }
  }
  return saved;
}
