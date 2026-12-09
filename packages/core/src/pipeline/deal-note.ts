/**
 * Pipeline notes stay in the existing `deals.notes` text column. Attachments
 * ride along as a trailer so the composer can round-trip files without a new
 * column. Plain notes written before this format stay plain notes.
 */

export type DealNoteAttachment = {
  name: string;
  url: string;
};

export const DEAL_NOTE_MARKDOWN_MAX = 20_000;
export const DEAL_NOTE_STORED_MAX = 80_000;
export const DEAL_NOTE_ATTACHMENT_MAX = 20;

const TRAILER_START = '<!-- hypha-deal-note-attachments';
const TRAILER_END = '-->';

export function unpackDealNote(stored: string | null | undefined): {
  markdown: string;
  attachments: DealNoteAttachment[];
} {
  if (!stored) return { markdown: '', attachments: [] };
  const start = stored.lastIndexOf(TRAILER_START);
  if (start === -1) return { markdown: stored, attachments: [] };
  const end = stored.indexOf(TRAILER_END, start + TRAILER_START.length);
  if (end === -1) return { markdown: stored, attachments: [] };
  if (stored.slice(end + TRAILER_END.length).trim().length > 0) {
    return { markdown: stored, attachments: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored.slice(start + TRAILER_START.length, end).trim());
  } catch {
    return { markdown: stored, attachments: [] };
  }
  if (!Array.isArray(parsed)) return { markdown: stored, attachments: [] };
  return {
    markdown: stored.slice(0, start).replace(/\s+$/, ''),
    attachments: sanitizeAttachments(parsed),
  };
}

export function packDealNote(
  markdown: string,
  attachments: DealNoteAttachment[],
): string | null {
  const body = markdown.replace(/\s+$/, '').trim();
  const files = sanitizeAttachments(attachments);
  if (!body && files.length === 0) return null;
  if (files.length === 0) return body;
  const trailer = `${TRAILER_START}\n${JSON.stringify(files)}\n${TRAILER_END}`;
  return body ? `${body}\n\n${trailer}` : trailer;
}

/** Stored form of a note, so an unchanged composer does not write again. */
export function canonicalDealNote(
  stored: string | null | undefined,
): string | null {
  const { markdown, attachments } = unpackDealNote(stored);
  return packDealNote(markdown, attachments);
}

function sanitizeAttachments(value: unknown[]): DealNoteAttachment[] {
  const files: DealNoteAttachment[] = [];
  for (const item of value) {
    if (files.length >= DEAL_NOTE_ATTACHMENT_MAX) break;
    if (!item || typeof item !== 'object') continue;
    const record = item as { name?: unknown; url?: unknown };
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    const url = typeof record.url === 'string' ? record.url.trim() : '';
    if (!name || name.length > 255) continue;
    if (!isHttpUrl(url) || url.length > 2000) continue;
    files.push({ name, url });
  }
  return files;
}

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
