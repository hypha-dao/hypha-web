'use client';

import { Wave } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { ENERGY_TIME_CHART_FRAME } from './energy-time-chart';

const frame = ENERGY_TIME_CHART_FRAME;
const plotLeft = (frame.padLeft / frame.width) * 100;
const plotWidth =
  ((frame.width - frame.padLeft - frame.padRight) / frame.width) * 100;
const plotTop = (frame.padTop / frame.height) * 100;
const plotHeight =
  ((frame.height - frame.padTop - frame.padBottom) / frame.height) * 100;

/**
 * Loading mask for the home line chart. It uses the chart's frame so the
 * sweep covers the plot, including the space for the axis labels, instead of
 * the bar chart placeholder used on the detailed energy view.
 */
export function HomeChartSkeleton({ height = 340 }: { height?: number }) {
  return (
    <div className="w-full" role="status" aria-busy="true">
      <div
        className="relative mx-auto w-full"
        data-home-chart-frame=""
        style={{
          aspectRatio: `${frame.width} / ${frame.height}`,
          maxWidth: `min(100%, calc(${height}px * ${frame.width} / ${frame.height}))`,
        }}
      >
        <div
          data-home-chart-plot=""
          className="absolute"
          style={{
            left: `${plotLeft}%`,
            width: `${plotWidth}%`,
            top: `${plotTop}%`,
            height: `${plotHeight}%`,
          }}
        >
          <Wave className="h-full w-full rounded-none" />
        </div>
        {Array.from({ length: 5 }, (_, index) => (
          <span
            key={`y-${index}`}
            className="absolute z-[1] h-px bg-foreground/10"
            style={{
              left: `${plotLeft}%`,
              width: `${plotWidth}%`,
              top: `${plotTop + (plotHeight * index) / 4}%`,
            }}
          />
        ))}
        {Array.from({ length: 5 }, (_, index) => (
          <Wave
            key={`tick-${index}`}
            className="absolute h-2"
            style={{
              left: `${((frame.padLeft - 28) / frame.width) * 100}%`,
              width: `${(20 / frame.width) * 100}%`,
              top: `${plotTop + (plotHeight * index) / 4}%`,
              transform: 'translateY(-50%)',
            }}
          />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <Wave className="h-2 w-5" />
            <Wave className="h-3 w-20 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Matches the home figures: label + value (caption only from sm). */
export function HomeFiguresSkeleton({
  size = 'large',
  className,
}: {
  size?: 'large' | 'small';
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-3 gap-3 sm:gap-0 sm:divide-x sm:divide-border',
        className,
      )}
      role="status"
      aria-busy="true"
    >
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          className={cn(
            'min-w-0 text-center sm:text-left',
            index === 0 && 'sm:pr-6',
            index === 1 && 'sm:px-6',
            index === 2 && 'sm:pl-6',
          )}
        >
          <Wave
            className="mx-auto h-3 w-24 max-w-full sm:mx-0"
            delayMs={index * 80}
          />
          <Wave
            className={cn(
              'mx-auto max-w-full sm:mx-0',
              size === 'small'
                ? 'mt-1 h-6 w-14'
                : 'mt-1.5 h-7 w-20 sm:h-8 sm:w-24',
            )}
            delayMs={index * 80 + 40}
          />
          <Wave
            className="mt-1.5 hidden h-3 w-36 max-w-full sm:block"
            delayMs={index * 80 + 80}
          />
        </div>
      ))}
    </div>
  );
}
