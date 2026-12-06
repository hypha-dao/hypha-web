/**
 * Inline switcher besides the label: 24px mark, two 6px gaps, 12px chevron.
 * Matches `gap-1.5` and the `h-3 w-3` chevron on the mobile space trigger.
 */
export const SPACE_NAME_INLINE_CHROME_PX = 24 + 6 + 12 + 6;

/** Collapsed hit target — same 36px rhythm as the header icon buttons. */
export const SPACE_NAME_ICON_PX = 36;

/**
 * Expanded trigger adds `pl-1.5` (6) and `pr-2` (8) around the inline chrome.
 */
export const SPACE_NAME_OVERLAY_CHROME_PX = SPACE_NAME_INLINE_CHROME_PX + 6 + 8;

/** Clear gap between the expanded name and the language / profile cluster. */
export const SPACE_NAME_END_GAP_PX = 12;

/**
 * Extra room required before a collapsed name returns to the row, so a
 * 1px resize cannot flicker between the icon and the label.
 */
export const SPACE_NAME_FIT_HYSTERESIS_PX = 8;

/**
 * Whether the full space name fits in the row without covering the menu
 * icons or the profile.
 * A non-finite `availablePx` means the row has not been measured yet.
 * `<= 0` means the trailing cluster already fills the row.
 */
export function spaceNameFitsInline(input: {
  availablePx: number;
  labelPx: number;
  collapsed: boolean;
}): boolean {
  if (!Number.isFinite(input.availablePx) || !(input.labelPx > 0)) return true;
  if (input.availablePx <= 0) return false;
  const slack = input.collapsed ? SPACE_NAME_FIT_HYSTERESIS_PX : 1;
  return (
    input.labelPx + SPACE_NAME_INLINE_CHROME_PX + slack <= input.availablePx
  );
}

/**
 * Width of the name after it expands over the menu icons.
 * Stops short of the language / profile cluster, and stays only as wide
 * as the label when that is shorter than the free room.
 */
export function spaceNameOverlayWidth(input: {
  labelPx: number;
  roomPx: number;
}): number {
  const content = Math.max(0, input.labelPx) + SPACE_NAME_OVERLAY_CHROME_PX;
  const cap = Math.max(
    SPACE_NAME_ICON_PX,
    input.roomPx - SPACE_NAME_END_GAP_PX,
  );
  return Math.max(SPACE_NAME_ICON_PX, Math.min(content, cap));
}
