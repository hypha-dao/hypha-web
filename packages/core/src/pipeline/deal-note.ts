/**
 * Pipeline notes stay in the existing `deals.notes` text column. Images,
 * documents, and a video link ride along as a trailer so the composer can
 * round-trip the same media as a signal without a new column. Plain notes
 * written before this format stay plain notes.
 */

export type DealNoteAttachment = {
  name: string;
  url: string;
};

export type DealNoteMedia = {
  images: DealNoteAttachment[];
  documents: DealNoteAttachment[];
  videoUrl: string | null;
};

export const DEAL_NOTE_MARKDOWN_MAX = 20_000;
/**
 * A full note is the markdown plus 16 file names, 16 http(s) URLs, and one
 * video URL. `<` and `>` in that trailer are stored as `\u003c` / `\u003e`
 * (six characters each), so the encoded worst case is about 249,000
 * characters. The notes column itself is unlimited text; this only bounds
 * the request schema.
 */
export const DEAL_NOTE_STORED_MAX = 250_000;
/** Matches the signal image and document caps. */
export const DEAL_NOTE_IMAGE_MAX = 8;
export const DEAL_NOTE_DOCUMENT_MAX = 8;
export const DEAL_NOTE_ATTACHMENT_MAX =
  DEAL_NOTE_IMAGE_MAX + DEAL_NOTE_DOCUMENT_MAX;

const VIDEO_URL_MAX = 2000;
const TRAILER_START = '<!-- hypha-deal-note-attachments';
const TRAILER_END = '-->';

const EMPTY_MEDIA: DealNoteMedia = {
  images: [],
  documents: [],
  videoUrl: null,
};

export function unpackDealNote(stored: string | null | undefined): {
  markdown: string;
} & DealNoteMedia {
  if (!stored) return { markdown: '', ...EMPTY_MEDIA };
  const start = stored.lastIndexOf(TRAILER_START);
  if (start === -1) return plain(stored);
  const end = stored.indexOf(TRAILER_END, start + TRAILER_START.length);
  if (end === -1) return plain(stored);
  if (stored.slice(end + TRAILER_END.length).trim().length > 0) {
    return plain(stored);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored.slice(start + TRAILER_START.length, end).trim());
  } catch {
    return plain(stored);
  }
  const media = readMedia(parsed);
  if (!media) return plain(stored);
  return {
    markdown: stored.slice(0, start).trimEnd(),
    ...media,
  };
}

export function packDealNote(
  markdown: string,
  media: DealNoteMedia,
): string | null {
  const body = markdown.trim();
  const files = normalizeMedia(media);
  if (!body && !hasMedia(files)) return null;
  // A typed trailer must stay in the note. An outer trailer keeps unpack from
  // treating that text as the stored media, even when this note has none.
  if (!hasMedia(files) && !body.includes(TRAILER_START)) return body;
  const trailer = `${TRAILER_START}\n${trailerJson(files)}\n${TRAILER_END}`;
  return body ? `${body}\n\n${trailer}` : trailer;
}

/** Stored form of a note, so an unchanged composer does not write again. */
export function canonicalDealNote(
  stored: string | null | undefined,
): string | null {
  const { markdown, images, documents, videoUrl } = unpackDealNote(stored);
  return packDealNote(markdown, { images, documents, videoUrl });
}

/** Keep `<` and `>` out of the comment so a file name cannot close the trailer. */
function trailerJson(media: DealNoteMedia): string {
  return JSON.stringify(media)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
}

function plain(stored: string): { markdown: string } & DealNoteMedia {
  return { markdown: stored, ...EMPTY_MEDIA };
}

function hasMedia(media: DealNoteMedia): boolean {
  return (
    media.images.length > 0 ||
    media.documents.length > 0 ||
    Boolean(media.videoUrl)
  );
}

function normalizeMedia(media: DealNoteMedia): DealNoteMedia {
  return {
    images: sanitizeAttachments(media.images, DEAL_NOTE_IMAGE_MAX),
    documents: sanitizeAttachments(media.documents, DEAL_NOTE_DOCUMENT_MAX),
    videoUrl: sanitizeVideo(media.videoUrl),
  };
}

/**
 * A bare array is the first trailer shape, which stored every file as a
 * document. An object is the image, document, and video-link shape.
 */
function readMedia(parsed: unknown): DealNoteMedia | null {
  if (Array.isArray(parsed)) {
    return {
      images: [],
      documents: sanitizeAttachments(parsed, DEAL_NOTE_DOCUMENT_MAX),
      videoUrl: null,
    };
  }
  if (!parsed || typeof parsed !== 'object') return null;
  if (
    !('images' in parsed) &&
    !('documents' in parsed) &&
    !('videoUrl' in parsed)
  ) {
    return null;
  }
  const record = parsed as {
    images?: unknown;
    documents?: unknown;
    videoUrl?: unknown;
  };
  return {
    images: Array.isArray(record.images)
      ? sanitizeAttachments(record.images, DEAL_NOTE_IMAGE_MAX)
      : [],
    documents: Array.isArray(record.documents)
      ? sanitizeAttachments(record.documents, DEAL_NOTE_DOCUMENT_MAX)
      : [],
    videoUrl: sanitizeVideo(record.videoUrl),
  };
}

function sanitizeAttachments(
  value: unknown[],
  limit: number,
): DealNoteAttachment[] {
  const files: DealNoteAttachment[] = [];
  for (const item of value) {
    if (files.length >= limit) break;
    if (!item || typeof item !== 'object') continue;
    const record = item as { name?: unknown; url?: unknown };
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    const url = typeof record.url === 'string' ? record.url.trim() : '';
    if (!name || name.length > 255) continue;
    if (!isHttpUrl(url) || url.length > VIDEO_URL_MAX) continue;
    files.push({ name, url });
  }
  return files;
}

function sanitizeVideo(value: unknown): string | null {
  const url = typeof value === 'string' ? value.trim() : '';
  if (!url || url.length > VIDEO_URL_MAX || !isHttpUrl(url)) return null;
  return url;
}

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
