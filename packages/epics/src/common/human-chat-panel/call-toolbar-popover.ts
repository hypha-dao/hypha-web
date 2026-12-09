import { cn } from '@hypha-platform/ui-utils';
import type { CallControlsPlacement } from './call-surface-chrome';

/** Side a toolbar menu opens on, relative to its trigger (or the PiP window). */
export type CallToolbarPopoverSide = CallControlsPlacement;

/**
 * How far a side menu moves along the bar to stay inside `bounds` (with a small margin); 0 when it
 * fits. A menu taller than the bounds keeps its top in view.
 */
export function callToolbarPopoverShift(
  menu: { top: number; bottom: number },
  bounds: { top: number; bottom: number },
  margin = 8,
): number {
  const up = Math.min(0, bounds.bottom - margin - menu.bottom);
  const top = menu.top + up;
  return Math.round(up + Math.max(0, bounds.top + margin - top));
}

/**
 * Position classes of a call toolbar menu. Menus open into the call, away from the edge the bar
 * sits on (`side`): above a bottom bar, below a top bar, beside a side bar. In the Document PiP
 * they are fixed to the window instead (a trigger-relative menu could pass its edge).
 */
export function callToolbarPopoverPositionClass(input: {
  side?: CallToolbarPopoverSide;
  /** Which edge of the trigger the menu keeps (along the bar). */
  align?: 'start' | 'center' | 'end';
  pip?: boolean;
}): string {
  const side = input.side ?? 'top';
  const align = input.align ?? 'end';
  if (input.pip) {
    return cn(
      'fixed left-1/2 -translate-x-1/2',
      side === 'bottom' ? 'top-14' : 'bottom-14',
    );
  }
  if (side === 'top' || side === 'bottom') {
    return cn(
      'absolute',
      side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
      align === 'start'
        ? 'left-0'
        : align === 'center'
        ? 'left-1/2 -translate-x-1/2'
        : 'right-0',
    );
  }
  return cn(
    'absolute top-1/2 -translate-y-1/2',
    side === 'right' ? 'left-full ml-2' : 'right-full mr-2',
  );
}
