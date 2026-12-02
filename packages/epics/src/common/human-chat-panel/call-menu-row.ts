import { cn } from '@hypha-platform/ui-utils';

/**
 * State look of a row in the call menus (layout, camera, microphone, speaker, background, share
 * quality, voice setup, recording, bar placement): the chosen row carries a soft fill over the whole
 * row (no marker), the others a hover fill. Dark menus sit on the call's glass, light ones in the
 * sidebar banner. The geometry (padding, text size) stays with the menu; `aria-checked` stays the
 * semantic state.
 */
export function callMenuRowStateClass(input: {
  selected?: boolean;
  dark: boolean;
}): string {
  return cn(callMenuRowFocusClass(input.dark), callMenuRowFill(input));
}

/**
 * Keyboard focus, the same on every row and independent of the selection: an inset ring, so a
 * focused row reads as focused even next to (or on) the selected one.
 */
export function callMenuRowFocusClass(dark: boolean): string {
  return dark
    ? 'focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white/70'
    : 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
}

function callMenuRowFill(input: { selected?: boolean; dark: boolean }): string {
  if (input.selected) {
    return input.dark
      ? 'bg-white/15 font-medium hover:bg-white/20 focus-visible:bg-white/20'
      : 'bg-muted font-medium hover:bg-muted';
  }
  return input.dark
    ? 'hover:bg-white/10 focus-visible:bg-white/10'
    : 'hover:bg-muted/80 focus-visible:bg-muted/80';
}

/** Whole menu row: geometry plus the state look. */
export function callMenuRowClass(input: {
  selected?: boolean;
  dark: boolean;
  className?: string;
}): string {
  return cn(
    'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-1 transition-colors focus-visible:outline-none disabled:cursor-not-allowed motion-reduce:transition-none',
    callMenuRowStateClass(input),
    input.className,
  );
}
