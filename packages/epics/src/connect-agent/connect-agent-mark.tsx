'use client';

import { cn } from '@hypha-platform/ui-utils';

/**
 * Hypha threads grow into a calm round presence: your agent. The ring with a dot at its centre is
 * the oracle, and a small spark on its side says intelligence. Drawn like `MemberHomeMark`
 * (1.5 px ink lines, square ends) so the two read as one family; currentColor keeps it ink on
 * paper in light and paper on ink in dark. The ring and dot carry the meaning, so the mark still
 * reads at 16 px, where the spark shrinks to an accent.
 */
export function ConnectAgentMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={cn('h-6 w-6 shrink-0 text-foreground', className)}
    >
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      >
        <path d="M14.5 17H3.4M11.5 17 8 12.2 4 10.4M8 12.2 8.4 7.4M11.5 17 8 21.8 4 23.6M8 21.8 8.4 26.6" />
        <circle cx="22" cy="17" r="7" />
      </g>
      <circle cx="22" cy="17" r="2.2" fill="currentColor" />
      <path
        d="M27.6 2.4Q28.1 5.1 30.8 5.6 28.1 6.1 27.6 8.8 27.1 6.1 24.4 5.6 27.1 5.1 27.6 2.4z"
        fill="currentColor"
      />
    </svg>
  );
}
