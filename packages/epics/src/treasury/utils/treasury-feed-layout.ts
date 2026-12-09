export const TREASURY_FEED_LAYOUTS = ['list', 'cards'] as const;

export type TreasuryFeedLayout = (typeof TREASURY_FEED_LAYOUTS)[number];

/** Cards match the wallet people already use. */
export const DEFAULT_TREASURY_FEED_LAYOUT =
  'cards' satisfies TreasuryFeedLayout;

/** One preference for this browser, shared across spaces. Separate from other feeds. */
export const TREASURY_FEED_LAYOUT_STORAGE_KEY = 'hypha.treasuryFeedLayout';

export function parseTreasuryFeedLayout(
  raw: string | null | undefined,
): TreasuryFeedLayout | null {
  if (raw === 'list' || raw === 'cards') return raw;
  return null;
}

export function readStoredTreasuryFeedLayout(): TreasuryFeedLayout {
  if (typeof window === 'undefined') return DEFAULT_TREASURY_FEED_LAYOUT;
  try {
    return (
      parseTreasuryFeedLayout(
        window.localStorage.getItem(TREASURY_FEED_LAYOUT_STORAGE_KEY),
      ) ?? DEFAULT_TREASURY_FEED_LAYOUT
    );
  } catch {
    return DEFAULT_TREASURY_FEED_LAYOUT;
  }
}

export function writeStoredTreasuryFeedLayout(
  layout: TreasuryFeedLayout,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TREASURY_FEED_LAYOUT_STORAGE_KEY, layout);
  } catch {
    // ignore quota / privacy mode
  }
}
