'use client';

import { cn } from '@hypha-platform/ui-utils';

/**
 * Mycelium details of the call tiles (#2597), in the language of `MemberHomeMark`: straight
 * threads with square nodes, never decoration for its own sake.
 *
 * - `CallTileSpeakerThread`: a short thread in the space accent growing from the tile's bottom
 *   end corner when the person speaks (600 ms; drawn at once with reduced motion).
 * - `CallTileThreadField`: a very faint field of threads on a tile without a picture.
 */

const SPEAKER_THREAD_CSS = `
@keyframes hypha-call-thread-grow { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
@keyframes hypha-call-thread-node { from { opacity: 0; } to { opacity: 1; } }
.hypha-call-thread-path { stroke-dasharray: 100; stroke-dashoffset: 0; animation: hypha-call-thread-grow 600ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.hypha-call-thread-node { animation: hypha-call-thread-node 240ms ease-out 360ms both; }
@media (prefers-reduced-motion: reduce) {
  .hypha-call-thread-path, .hypha-call-thread-node { animation: none; }
}
`;

/** Thread segments from the corner (72,44) inward; `pathLength` normalises the draw. */
const SPEAKER_PATHS = [
  'M72 44 L55 35 L41 38',
  'M55 35 L51 23 L60 13',
  'M51 23 L38 19',
] as const;
const SPEAKER_NODES: ReadonlyArray<readonly [number, number, number]> = [
  [55, 35, 2.6],
  [41, 38, 1.6],
  [51, 23, 2],
  [60, 13, 1.6],
  [38, 19, 1.6],
];

export function CallTileSpeakerThread({
  compact = false,
}: {
  compact?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 72 44"
      aria-hidden
      focusable="false"
      data-call-speaker-thread=""
      className={cn(
        'pointer-events-none absolute bottom-0 end-0 rtl:-scale-x-100',
        compact ? 'h-[26px] w-[42px]' : 'h-[44px] w-[72px]',
      )}
      style={{ color: 'var(--space-accent, var(--color-accent-9))' }}
    >
      <style>{SPEAKER_THREAD_CSS}</style>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      >
        {SPEAKER_PATHS.map((d) => (
          <path
            key={d}
            d={d}
            pathLength={100}
            className="hypha-call-thread-path"
          />
        ))}
      </g>
      {SPEAKER_NODES.map(([x, y, size]) => (
        <rect
          key={`${x}-${y}`}
          x={x - size / 2}
          y={y - size / 2}
          width={size}
          height={size}
          fill="currentColor"
          className="hypha-call-thread-node"
        />
      ))}
    </svg>
  );
}

/** Three quiet fields; a person keeps theirs (picked from their id), so tiles do not all match. */
const FIELDS: ReadonlyArray<{
  paths: readonly string[];
  nodes: ReadonlyArray<readonly [number, number]>;
}> = [
  {
    paths: [
      'M-4 92 L38 70 L66 78 L104 52 L142 60 L204 26',
      'M38 70 L30 40 L52 14',
      'M104 52 L98 18',
      'M142 60 L160 96 L150 124',
    ],
    nodes: [
      [38, 70],
      [66, 78],
      [104, 52],
      [142, 60],
      [30, 40],
      [160, 96],
    ],
  },
  {
    paths: [
      'M-4 30 L46 44 L82 30 L124 58 L172 50 L204 74',
      'M46 44 L58 86 L40 124',
      'M124 58 L132 100',
      'M82 30 L92 -4',
    ],
    nodes: [
      [46, 44],
      [82, 30],
      [124, 58],
      [172, 50],
      [58, 86],
      [132, 100],
    ],
  },
  {
    paths: [
      'M20 124 L44 88 L86 96 L118 70 L166 82 L204 62',
      'M44 88 L36 52 L62 28 L58 -4',
      'M118 70 L126 36 L156 20',
    ],
    nodes: [
      [44, 88],
      [86, 96],
      [118, 70],
      [166, 82],
      [36, 52],
      [62, 28],
      [126, 36],
    ],
  },
];

function fieldIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % FIELDS.length;
}

export function CallTileThreadField({ seed = '' }: { seed?: string }) {
  const field = FIELDS[fieldIndex(seed)]!;
  return (
    <svg
      viewBox="0 0 200 120"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
      focusable="false"
      data-call-thread-field=""
      className="pointer-events-none absolute inset-0 h-full w-full text-white opacity-[0.045]"
    >
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="0.8"
        strokeLinecap="square"
        strokeLinejoin="miter"
        vectorEffect="non-scaling-stroke"
      >
        {field.paths.map((d) => (
          <path key={d} d={d} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
      {field.nodes.map(([x, y]) => (
        <rect
          key={`${x}-${y}`}
          x={x - 1.5}
          y={y - 1.5}
          width={3}
          height={3}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}
