'use client';

import { Pause } from 'lucide-react';

/**
 * #2862 D5/D18: the standard record mark, a red dot with a soft pulsing ring; a pause icon
 * without the ring when paused. Reduced motion keeps a static ring so the state still reads.
 * Decorative: whoever renders it gives the accessible name.
 */
export function CallRecordingDot({
  paused = false,
  sizePx = 14,
}: {
  paused?: boolean;
  sizePx?: number;
}) {
  if (paused) {
    return (
      <Pause
        aria-hidden
        data-call-recording-dot="paused"
        className="shrink-0 text-white/85"
        width={sizePx}
        height={sizePx}
        strokeWidth={2.6}
      />
    );
  }
  const dotPx = Math.round(sizePx * 0.58);
  return (
    <span
      aria-hidden
      data-call-recording-dot="recording"
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: sizePx, height: sizePx }}
    >
      <span
        data-call-recording-pulse=""
        className="absolute inset-0 rounded-full bg-red-400 opacity-30 motion-safe:animate-ping motion-safe:opacity-50"
      />
      <span
        className="relative rounded-full bg-red-400"
        style={{ width: dotPx, height: dotPx }}
      />
    </span>
  );
}
