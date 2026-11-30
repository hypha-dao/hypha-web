export const MEMBER_FEED_LAYOUTS = ['list', 'cards'] as const;

export type MemberFeedLayout = (typeof MEMBER_FEED_LAYOUTS)[number];

/** Cards match the members page people already use. */
export const DEFAULT_MEMBER_FEED_LAYOUT = 'cards' satisfies MemberFeedLayout;

/** One preference for this browser, shared across spaces. Separate from quests and signals. */
export const MEMBER_FEED_LAYOUT_STORAGE_KEY = 'hypha.memberFeedLayout';

export function parseMemberFeedLayout(
  raw: string | null | undefined,
): MemberFeedLayout | null {
  if (raw === 'list' || raw === 'cards') return raw;
  return null;
}

export function readStoredMemberFeedLayout(): MemberFeedLayout {
  if (typeof window === 'undefined') return DEFAULT_MEMBER_FEED_LAYOUT;
  try {
    return (
      parseMemberFeedLayout(
        window.localStorage.getItem(MEMBER_FEED_LAYOUT_STORAGE_KEY),
      ) ?? DEFAULT_MEMBER_FEED_LAYOUT
    );
  } catch {
    return DEFAULT_MEMBER_FEED_LAYOUT;
  }
}

export function writeStoredMemberFeedLayout(layout: MemberFeedLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MEMBER_FEED_LAYOUT_STORAGE_KEY, layout);
  } catch {
    // ignore quota / privacy mode
  }
}
