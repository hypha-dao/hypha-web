/** Hold time before a message opens its menu. Matches a native long-press. */
export const MESSAGE_LONG_PRESS_MS = 500;

/** Movement past this cancels the press so scrolling does not open the menu. */
export const MESSAGE_LONG_PRESS_SLOP_PX = 10;

const MESSAGE_LONG_PRESS_INTERACTIVE =
  'button, a, input, textarea, select, label, [role="menuitem"], [contenteditable="true"]';

/** Presses that start on a control keep that control. They do not open the menu. */
export function messageLongPressIgnoresTarget(
  target: EventTarget | null,
): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) {
    return true;
  }
  return target.closest(MESSAGE_LONG_PRESS_INTERACTIVE) != null;
}

/** True when the finger has moved far enough that this is a scroll, not a hold. */
export function messageLongPressCancelledByMove(
  dx: number,
  dy: number,
): boolean {
  return (
    dx * dx + dy * dy > MESSAGE_LONG_PRESS_SLOP_PX * MESSAGE_LONG_PRESS_SLOP_PX
  );
}
