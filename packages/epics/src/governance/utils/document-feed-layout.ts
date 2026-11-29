export const DOCUMENT_FEED_LAYOUTS = ['list', 'cards'] as const;

export type DocumentFeedLayout = (typeof DOCUMENT_FEED_LAYOUTS)[number];

/** Cards match the agreements grid people already use. */
export const DEFAULT_DOCUMENT_FEED_LAYOUT =
  'cards' satisfies DocumentFeedLayout;

/** One preference for this browser, shared across spaces. */
export const DOCUMENT_FEED_LAYOUT_STORAGE_KEY = 'hypha.documentFeedLayout';

export function parseDocumentFeedLayout(
  raw: string | null | undefined,
): DocumentFeedLayout | null {
  if (raw === 'list' || raw === 'cards') return raw;
  return null;
}

export function readStoredDocumentFeedLayout(): DocumentFeedLayout {
  if (typeof window === 'undefined') return DEFAULT_DOCUMENT_FEED_LAYOUT;
  try {
    return (
      parseDocumentFeedLayout(
        window.localStorage.getItem(DOCUMENT_FEED_LAYOUT_STORAGE_KEY),
      ) ?? DEFAULT_DOCUMENT_FEED_LAYOUT
    );
  } catch {
    return DEFAULT_DOCUMENT_FEED_LAYOUT;
  }
}

export function writeStoredDocumentFeedLayout(
  layout: DocumentFeedLayout,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOCUMENT_FEED_LAYOUT_STORAGE_KEY, layout);
  } catch {
    // ignore quota / privacy mode
  }
}
