import { cn } from '@hypha-platform/ui-utils';

/** Full-screen scrim on phones. The left rail width is still set there and otherwise leaves a dark strip. */
export const FUND_SPACE_DIALOG_OVERLAY_CLASS = 'max-md:left-0 max-md:right-0';

/** Dialog shell for Fund a Space — under MenuTop, centered on the phone screen. */
export const FUND_SPACE_DIALOG_CONTENT_CLASS = cn(
  'flex max-h-[min(92dvh,calc(100dvh-var(--menu-top-height,70px)-1rem))] max-w-md flex-col gap-0 overflow-hidden p-0',
  'top-[max(0.5rem,calc(var(--menu-top-height,70px)+0.5rem))]! translate-y-0!',
  'max-md:left-1/2 max-md:w-[min(28rem,calc(100vw-1.5rem))]',
);
