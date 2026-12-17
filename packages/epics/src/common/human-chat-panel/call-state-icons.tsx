'use client';

import { useId, type ReactNode } from 'react';

export type CallStateIconKind =
  | 'attention'
  | 'energized'
  | 'discouraged'
  | 'tension'
  | 'away';

/** Rings of filled dots around 12,12 (the Energized icon). */
function dots(n: number, r: number, size: number, rotate = -90): ReactNode[] {
  return Array.from({ length: n }, (_, i) => {
    const a = ((rotate + (360 * i) / n) * Math.PI) / 180;
    return (
      <circle
        key={`${r}-${i}`}
        cx={Number((12 + r * Math.cos(a)).toFixed(3))}
        cy={Number((12 + r * Math.sin(a)).toFixed(3))}
        r={size}
        fill="currentColor"
        stroke="none"
      />
    );
  });
}

function AwayDrawing() {
  /** Many of these are on one page: the clip ids are each icon's own. */
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const left = `call-away-l-${id}`;
  const right = `call-away-r-${id}`;
  const person = (
    <>
      <circle cx="12" cy="7.6" r="3.5" />
      <path d="M4.6 20.5V19C4.6 15.8 7.4 13.9 12 13.9S19.4 15.8 19.4 19V20.5Z" />
    </>
  );
  return (
    <>
      <defs>
        <clipPath id={left}>
          <rect x="0" y="0" width="12" height="24" />
        </clipPath>
        <clipPath id={right}>
          <rect x="12" y="0" width="12" height="24" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${left})`} strokeLinejoin="round">
        {person}
      </g>
      <g
        clipPath={`url(#${right})`}
        strokeDasharray="1.6 1.9"
        strokeLinecap="butt"
      >
        {person}
      </g>
    </>
  );
}

function drawing(kind: CallStateIconKind): ReactNode {
  switch (kind) {
    case 'attention':
      return (
        <>
          <circle cx="12" cy="12" r="2.3" fill="currentColor" stroke="none" />
          <g strokeLinecap="round">
            <path d="M8.2 8.2A5.4 5.4 0 0 0 8.2 15.8M15.8 8.2A5.4 5.4 0 0 1 15.8 15.8M5 5.2A9.7 9.7 0 0 0 5 18.8M19 5.2A9.7 9.7 0 0 1 19 18.8" />
          </g>
        </>
      );
    case 'energized':
      return (
        <>
          {dots(6, 3.6, 0.95)}
          {dots(10, 7.3, 1.2, -72)}
          {dots(10, 10.7, 0.8)}
        </>
      );
    case 'discouraged':
      return (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 8Q7.75 12.5 12 8T20.5 8" />
          <path d="M7 14.5Q9.5 17.5 12 14.5T17 14.5" />
        </g>
      );
    case 'tension':
      return (
        <>
          <path d="M2.5 13L6.5 6.5L10 16.5L14 5.5L17.5 15.5L21.5 9" />
          <rect
            x="20.1"
            y="7.6"
            width="2.8"
            height="2.8"
            fill="currentColor"
            stroke="none"
          />
        </>
      );
    case 'away':
      return <AwayDrawing />;
  }
}

/** #2857: the marks of the in-call states. They take the color of the text around them. */
export function CallStateIcon({
  kind,
  sizePx,
  className,
}: {
  kind: CallStateIconKind;
  sizePx: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      focusable="false"
      data-call-state-icon={kind}
      className={className}
      width={sizePx}
      height={sizePx}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sizePx <= 16 ? 2 : 1.75}
      strokeLinecap="square"
      strokeLinejoin="miter"
    >
      {drawing(kind)}
    </svg>
  );
}
