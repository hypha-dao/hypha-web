'use client';

import * as React from 'react';
import { curvePointsPath } from './chart-curve';

export type EnergyTimeSeries = {
  key: string;
  label: string;
  color: string;
  values: number[];
  dash?: string;
  dots?: boolean;
};

const VIEW_W = 720;
const VIEW_H = 280;
/** Room for tick + unit (e.g. "10 kWh"). */
const PAD_L = 56;
const PAD_R = 16;
const PAD_T = 16;
const PAD_B = 32;

/** Frame shared with the home-chart loading mask so the mask sits on the plot. */
export const ENERGY_TIME_CHART_FRAME = {
  width: VIEW_W,
  height: VIEW_H,
  padLeft: PAD_L,
  padRight: PAD_R,
  padTop: PAD_T,
  padBottom: PAD_B,
} as const;
const INNER_W = VIEW_W - PAD_L - PAD_R;
const INNER_H = VIEW_H - PAD_T - PAD_B;
const MAX_X_LABELS = 6;

const niceMax = (max: number) => {
  if (max <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(max)));
  const n = max / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
};

const formatTick = (value: number, locale: string) => {
  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toLocaleString(locale, {
      maximumFractionDigits: 1,
    })}k`;
  }
  if (Math.abs(value) < 10) {
    return value.toLocaleString(locale, { maximumFractionDigits: 1 });
  }
  return value.toLocaleString(locale, { maximumFractionDigits: 0 });
};

const labelIndices = (count: number) => {
  if (count <= 0) return [];
  if (count <= MAX_X_LABELS) {
    return Array.from({ length: count }, (_, index) => index);
  }
  const step = Math.ceil((count - 1) / (MAX_X_LABELS - 1));
  const indices: number[] = [];
  for (let index = 0; index < count; index += step) indices.push(index);
  const last = count - 1;
  if (indices.at(-1) !== last) indices.push(last);
  return indices;
};

const markerIndices = (values: number[]) => {
  if (values.length <= 8) return values.map((_, index) => index);
  const marks = new Set<number>([values.length - 1]);
  let peak = 0;
  values.forEach((value, index) => {
    if (value >= (values[peak] ?? 0)) peak = index;
  });
  marks.add(peak);
  return [...marks];
};

export function EnergyTimeChart({
  series,
  labels,
  height = 340,
  valueSuffix = '',
  locale,
  name,
  timeHeading,
}: {
  series: EnergyTimeSeries[];
  /** Time labels, one per reading. */
  labels: string[];
  height?: number;
  valueSuffix?: string;
  /** Locale for axis ticks and tooltip numbers. */
  locale: string;
  /** Accessible name for the chart and the data table. */
  name: string;
  /** Column heading for the time axis in the data table. */
  timeHeading: string;
}) {
  const [hovered, setHovered] = React.useState<number | null>(null);
  const count = labels.length;
  const slot = INNER_W / Math.max(count, 1);
  const rawMax = Math.max(1, ...series.flatMap((item) => item.values));
  const max = niceMax(rawMax);
  const yFor = (value: number) => PAD_T + INNER_H - (INNER_H * value) / max;
  const ticks = React.useMemo(() => new Set(labelIndices(count)), [count]);
  const fmt = (value: number) =>
    `${value.toLocaleString(locale, {
      maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1,
    })}${valueSuffix}`;

  const tooltip = React.useMemo(() => {
    if (hovered === null) return null;
    const topValue = Math.max(
      ...series.map((item) => item.values[hovered] ?? 0),
    );
    return {
      leftPct: ((PAD_L + slot * (hovered + 0.5)) / VIEW_W) * 100,
      topPct: ((PAD_T + INNER_H - (INNER_H * topValue) / max) / VIEW_H) * 100,
      label: labels[hovered] ?? '',
      rows: series.map((item) => ({
        label: item.label,
        color: item.color,
        value: item.values[hovered] ?? 0,
      })),
    };
  }, [hovered, labels, max, series, slot]);

  return (
    <div className="w-full">
      <div
        className="relative mx-auto w-full"
        style={{
          // Cap width from the intended height so aspect-ratio can resolve
          // height. Pairing w-full with maxHeight alone leaves a wide short
          // box; the SVG then letterboxes into a tiny unreadable plot.
          aspectRatio: `${VIEW_W} / ${VIEW_H}`,
          maxWidth: `min(100%, calc(${height}px * ${VIEW_W} / ${VIEW_H}))`,
        }}
      >
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={name}
        >
          {Array.from({ length: 5 }).map((_, index) => {
            const y = PAD_T + (INNER_H * index) / 4;
            const value = max - (max * index) / 4;
            return (
              <g key={`y-${index}`}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={VIEW_W - PAD_R}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.08}
                  strokeWidth={1}
                />
                <text
                  x={PAD_L - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-neutral-11"
                  style={{ fontSize: 10 }}
                >
                  {`${formatTick(value, locale)}${valueSuffix}`}
                </text>
              </g>
            );
          })}
          {[...ticks].map((index) => (
            <line
              key={`x-${index}`}
              x1={PAD_L + slot * (index + 0.5)}
              y1={PAD_T}
              x2={PAD_L + slot * (index + 0.5)}
              y2={PAD_T + INNER_H}
              stroke="currentColor"
              strokeOpacity={0.08}
              strokeWidth={1}
            />
          ))}
          {series.map((item) => {
            const points = item.values.map((value, index) => ({
              x: PAD_L + slot * (index + 0.5),
              y: yFor(value ?? 0),
            }));
            return (
              <g key={item.key}>
                <path
                  d={curvePointsPath(points)}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={item.dots ? 2.4 : 1.6}
                  strokeDasharray={item.dash}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {(item.dots
                  ? item.values.length <= 16
                    ? item.values.map((_, index) => index)
                    : markerIndices(item.values)
                  : [item.values.length - 1]
                ).map((index) => {
                  const point = points[index];
                  if (!point || index < 0) return null;
                  return (
                    <circle
                      key={index}
                      cx={point.x}
                      cy={point.y}
                      r={item.dots ? 3.5 : 2.5}
                      fill={item.color}
                    />
                  );
                })}
              </g>
            );
          })}
          {[...ticks].map((index) => (
            <text
              key={`label-${index}`}
              x={PAD_L + slot * (index + 0.5)}
              y={VIEW_H - 10}
              textAnchor="middle"
              className="fill-neutral-11"
              style={{ fontSize: 10 }}
            >
              {labels[index]}
            </text>
          ))}
          {labels.map((label, index) => (
            <rect
              key={`band-${index}`}
              data-chart-band=""
              x={PAD_L + slot * index}
              y={PAD_T}
              width={slot}
              height={INNER_H}
              fill={hovered === index ? 'currentColor' : 'transparent'}
              fillOpacity={hovered === index ? 0.04 : 0}
              style={{ cursor: 'pointer' }}
              tabIndex={0}
              role="button"
              aria-label={label}
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() =>
                setHovered((current) => (current === index ? null : current))
              }
              onFocus={() => setHovered(index)}
              onBlur={() =>
                setHovered((current) => (current === index ? null : current))
              }
            />
          ))}
        </svg>
        {tooltip ? (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+8px)] whitespace-nowrap rounded-lg border border-border bg-background-2 px-2.5 py-1.5 shadow-lg"
            style={{ left: `${tooltip.leftPct}%`, top: `${tooltip.topPct}%` }}
          >
            <p className="mb-1 text-1 font-medium text-foreground">
              {tooltip.label}
            </p>
            {tooltip.rows.map((row) => (
              <div key={row.label} className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <span className="text-1 text-neutral-11">{row.label}</span>
                <span className="text-1 font-medium text-foreground">
                  {fmt(row.value)}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {series.map((item) => (
          <div key={item.key} className="flex min-w-0 items-center gap-1.5">
            <svg width="22" height="8" aria-hidden className="shrink-0">
              <line
                x1="0"
                y1="4"
                x2="22"
                y2="4"
                stroke={item.color}
                strokeWidth={item.dots ? 2 : 1.5}
                strokeDasharray={item.dash}
              />
              {item.dots ? (
                <circle cx="11" cy="4" r="2.25" fill={item.color} />
              ) : null}
            </svg>
            <span className="truncate text-[12px] leading-none text-muted-foreground">
              {item.label}
            </span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{name}</caption>
        <thead>
          <tr>
            <th scope="col">{timeHeading}</th>
            {series.map((item) => (
              <th key={item.key} scope="col">
                {item.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((label, index) => (
            <tr key={`${label}-${index}`}>
              <th scope="row">{label}</th>
              {series.map((item) => (
                <td key={item.key}>{fmt(item.values[index] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
