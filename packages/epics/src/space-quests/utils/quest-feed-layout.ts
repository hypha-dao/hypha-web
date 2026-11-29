export const QUEST_FEED_LAYOUTS = ['list', 'cards'] as const;

export type QuestFeedLayout = (typeof QUEST_FEED_LAYOUTS)[number];

/** Cards match the quest page people already use. */
export const DEFAULT_QUEST_FEED_LAYOUT = 'cards' satisfies QuestFeedLayout;

/** One preference for this browser, shared across spaces. Separate from signals. */
export const QUEST_FEED_LAYOUT_STORAGE_KEY = 'hypha.questFeedLayout';

export function parseQuestFeedLayout(
  raw: string | null | undefined,
): QuestFeedLayout | null {
  if (raw === 'list' || raw === 'cards') return raw;
  return null;
}

export function readStoredQuestFeedLayout(): QuestFeedLayout {
  if (typeof window === 'undefined') return DEFAULT_QUEST_FEED_LAYOUT;
  try {
    return (
      parseQuestFeedLayout(
        window.localStorage.getItem(QUEST_FEED_LAYOUT_STORAGE_KEY),
      ) ?? DEFAULT_QUEST_FEED_LAYOUT
    );
  } catch {
    return DEFAULT_QUEST_FEED_LAYOUT;
  }
}

export function writeStoredQuestFeedLayout(layout: QuestFeedLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUEST_FEED_LAYOUT_STORAGE_KEY, layout);
  } catch {
    // ignore quota / privacy mode
  }
}
