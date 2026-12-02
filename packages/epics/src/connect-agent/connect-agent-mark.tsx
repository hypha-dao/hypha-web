'use client';

import { cn } from '@hypha-platform/ui-utils';

/**
 * Me, my AI agent and the connection between us. The plain ring is the person; the solid square
 * around it is the AI; the threads (Hypha's connection lines) grow out of the ring, cross the
 * square as paper-coloured lines and carry on in ink outside it. Drawn like `MemberHomeMark`
 * (1.5 px lines, square ends). `currentColor` is ink on paper in light and paper on ink in dark,
 * and `text-background` is the opposite, so the mark inverts with the theme.
 */
export function ConnectAgentMark({ className }: { className?: string }) {
  const line = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'square' as const,
    strokeLinejoin: 'miter' as const,
  };
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={cn('h-6 w-6 shrink-0 text-foreground', className)}
    >
      <rect x="13" y="7" width="18" height="18" fill="currentColor" />
      <path
        {...line}
        d="M13 16H3.4M10 16 6.5 11.2 3.6 9.6M6.5 11.2 6.9 6.6M10 16 6.5 20.8 3.6 22.4M6.5 20.8 6.9 25.4"
      />
      <g {...line} className="text-background">
        <circle cx="22" cy="16" r="5" />
        <path d="M17 16H13.8" />
      </g>
    </svg>
  );
}
