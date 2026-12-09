'use client';

import * as React from 'react';
import useSWR from 'swr';
import * as d3 from 'd3';
import { useAccessTokenReady } from '@hypha-platform/authentication';
import { isPayingSpacesDashboardEnabled } from '@hypha-platform/core/client';
import { useLocale, useTranslations } from 'next-intl';
import { CircleHelp } from 'lucide-react';
import {
  Badge,
  CardDescription,
  CardTitle,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@hypha-platform/ui';
import { useSpaceAccentPortalStyles } from '@hypha-platform/epics';
import {
  withMembersChartBaseline,
  type MembersMonthlyPoint,
} from './members-chart-baseline';
import { PayingSpacesDashboard } from '@web/components/paying-spaces-dashboard';
import { ExportTokenHoldersButton } from './export-token-holders-button';
import {
  createTokenHoldingsFetcher,
  TokenHoldingsFetchError,
  type TokenHoldingResponse,
} from './token-holdings-api';

type ChartSlice = TokenHoldingResponse['tokens'][number]['holdings'][number] & {
  hover_key: string;
  numeric: number;
};

type ActivityResponse = {
  found: boolean;
  space_slug: string;
  asOf: string;
  energy: {
    available: boolean;
  };
  proposals: {
    onVoting: number;
    accepted: number;
    refused: number;
  };
  signals: {
    total: number;
    priorities: string[];
    types: string[];
    tags: string[];
    items: Array<{
      id: number;
      priority: string;
      type: string;
      tags: string[];
      created_at: string;
      messages?: number;
      net_vote_count?: number;
    }>;
  };
  members: {
    monthly: Array<{
      month: string;
      people: number;
      spaces: number;
    }>;
  };
};

type DistributionHistoryResponse = {
  found: boolean;
  space_slug: string;
  asOf: string;
  window_days: number;
  token: {
    token_address: string;
    symbol: string;
    name: string;
    type: string;
  } | null;
  members: Array<{
    id: string;
    label: string;
  }>;
  points: Array<{
    date: string;
    cumulative_amount: number;
    share_pct: number;
  }>;
};

const PERCENTAGE_FORMATTER = d3.format('.1f');
/**
 * Overview charts render in the space tab, outside the hero accent scope.
 * The portal bridge supplies this space's accent; series are lightness steps
 * of that one hue. With no accent they stay a quiet neutral — never the
 * generic chart blue.
 */
const CHART_HUE =
  'var(--space-spot, var(--space-accent, var(--muted-foreground)))';
const SPACE_CHART_PALETTE_STYLE = {
  '--craft-chart-accent-1': `color-mix(in oklab, ${CHART_HUE} 20%, white 80%)`,
  '--craft-chart-accent-2': `color-mix(in oklab, ${CHART_HUE} 34%, white 66%)`,
  '--craft-chart-accent-3': `color-mix(in oklab, ${CHART_HUE} 50%, white 50%)`,
  '--craft-chart-accent-4': `color-mix(in oklab, ${CHART_HUE} 68%, white 32%)`,
  '--craft-chart-accent-5': CHART_HUE,
  '--craft-chart-accent-6': `color-mix(in oklab, ${CHART_HUE} 76%, black 24%)`,
  '--craft-chart-accent-7': `color-mix(in oklab, ${CHART_HUE} 58%, black 42%)`,
  '--craft-chart-accent-8': `color-mix(in oklab, ${CHART_HUE} 40%, black 60%)`,
} as React.CSSProperties;
const COLOR_RANGE = [
  'var(--craft-chart-accent-1)',
  'var(--craft-chart-accent-2)',
  'var(--craft-chart-accent-3)',
  'var(--craft-chart-accent-4)',
  'var(--craft-chart-accent-5)',
  'var(--craft-chart-accent-6)',
  'var(--craft-chart-accent-7)',
  'var(--craft-chart-accent-8)',
];
const OTHER_SLICE_COLOR =
  'color-mix(in oklab, var(--muted-foreground) 38%, white 62%)';
/** On voting / accepted / refused — clear light / mid / dark accent steps */
const PROPOSALS_COLOR_RANGE = [
  'var(--craft-chart-accent-2)',
  'var(--craft-chart-accent-5)',
  'var(--craft-chart-accent-8)',
];
const MEMBERS_COLOR_RANGE = {
  people: 'var(--craft-chart-accent-5)',
  spaces: 'var(--craft-chart-accent-2)',
};
/**
 * Precision donut separators: contiguous arcs + hairline page-ground stroke.
 * No padAngle wedges — those punch jagged gaps through thin holder slices.
 */
const DONUT_SEGMENT_STROKE = 'var(--background)';
const DONUT_SEGMENT_STROKE_WIDTH = 0.5;
const DONUT_PAD_ANGLE = 0;
const DONUT_CORNER_RADIUS = 0;
/** Chart panels: hairline only — never a filled white slab. */
const CHART_SECTION_CLASS =
  'flex min-w-0 flex-col border border-border !bg-transparent p-4';

function DashboardSectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2
      className="text-3 text-foreground"
      style={{ fontFamily: 'var(--font-family-heading)' }}
    >
      {children}
    </h2>
  );
}

function toNumericValue(raw: string): number {
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

/** True when the donut would show at least one slice — skip empty boxes. */
function tokenHasVisibleHoldings(
  token: TokenHoldingResponse['tokens'][number],
): boolean {
  return token.holdings.some((slice) => toNumericValue(slice.balance) > 0);
}

function formatAmount(raw: string, locale: string): string {
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return raw;
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
  }).format(parsed);
}

function prettifyTokenType(type: string): string {
  return type
    .split('_')
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ');
}

function capitalizeWords(value: string): string {
  return value.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

function isLikelyI18nKey(value: string): boolean {
  return (
    value.includes('.') &&
    /^[A-Za-z][A-Za-z0-9_.-]*$/.test(value) &&
    !value.includes(' ')
  );
}

function fetchOverviewActivity(
  slug: string,
  getAccessToken: (() => Promise<string | null>) | undefined,
) {
  return async (): Promise<ActivityResponse> => {
    const token = await getAccessToken?.();
    const headers: HeadersInit = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`/api/v1/spaces/${slug}/overview-activity`, {
      headers,
    });
    if (!response.ok) {
      throw new Error(`Failed to load overview activity (${response.status})`);
    }
    return (await response.json()) as ActivityResponse;
  };
}

function fetchDistributionHistory(
  slug: string,
  tokenAddress: string,
  memberId: string,
  getAccessToken: (() => Promise<string | null>) | undefined,
) {
  return async (): Promise<DistributionHistoryResponse> => {
    const token = await getAccessToken?.();
    const headers: HeadersInit = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const params = new URLSearchParams({
      token_address: tokenAddress,
      member: memberId,
    });
    const response = await fetch(
      `/api/v1/spaces/${slug}/token-distribution-history?${params.toString()}`,
      { headers },
    );
    if (!response.ok) {
      throw new Error(
        `Failed to load token distribution history (${response.status})`,
      );
    }
    return (await response.json()) as DistributionHistoryResponse;
  };
}

function formatMonthLabel(monthKey: string, locale: string): string {
  const [year, month] = monthKey.split('-').map((part) => Number(part));
  if (!year || !month) return monthKey;
  const date = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    year: '2-digit',
  }).format(date);
}

function TokenDonutChart({
  title,
  slices,
}: {
  title: string;
  slices: TokenHoldingResponse['tokens'][number]['holdings'];
}) {
  const locale = useLocale();
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const [hoveredSliceKey, setHoveredSliceKey] = React.useState<string | null>(
    null,
  );
  const chartData = React.useMemo(
    () =>
      slices
        .map((slice, index) => ({
          ...slice,
          hover_key: `${slice.display_name}-${
            slice.address ?? slice.slug ?? index
          }`,
          numeric: toNumericValue(slice.balance),
        }))
        .filter((slice) => slice.numeric > 0),
    [slices],
  );

  const pieData = React.useMemo(
    () =>
      d3
        .pie<ChartSlice>()
        .padAngle(DONUT_PAD_ANGLE)
        .sort(null)
        .value((item: ChartSlice) => item.numeric)(chartData),
    [chartData],
  );

  // Slightly thinner ring — reads as a precision gauge, not a comic pie.
  const outerRadius = 116;
  const activeOuterRadius = 118;
  const innerRadius = 82;
  const arcGenerator = React.useMemo(
    () =>
      d3
        .arc<d3.PieArcDatum<ChartSlice>>()
        .innerRadius(innerRadius)
        .outerRadius(outerRadius)
        .cornerRadius(DONUT_CORNER_RADIUS)
        .padAngle(DONUT_PAD_ANGLE),
    [],
  );
  const activeArcGenerator = React.useMemo(
    () =>
      d3
        .arc<d3.PieArcDatum<ChartSlice>>()
        .innerRadius(innerRadius)
        .outerRadius(activeOuterRadius)
        .cornerRadius(DONUT_CORNER_RADIUS)
        .padAngle(DONUT_PAD_ANGLE),
    [],
  );

  const colorScale = React.useMemo(() => {
    const domain = chartData.map((slice) => slice.display_name);
    return d3.scaleOrdinal<string, string>().domain(domain).range(COLOR_RANGE);
  }, [chartData]);
  const colorForSlice = React.useCallback(
    (slice: ChartSlice) =>
      slice.holder_kind === 'other' && !slice.address
        ? OTHER_SLICE_COLOR
        : colorScale(slice.display_name),
    [colorScale],
  );
  const hasHoveredSlice = hoveredSliceKey !== null;
  const hoveredSlice = chartData.find(
    (slice) => slice.hover_key === hoveredSliceKey,
  );
  const centerPrimary = hoveredSlice?.display_name ?? title;
  const centerSecondary = hoveredSlice
    ? `${PERCENTAGE_FORMATTER(hoveredSlice.share_pct)}%`
    : null;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="relative flex w-full items-center justify-center">
        <svg
          viewBox="-140 -140 280 280"
          role="img"
          aria-label={tTokenHoldings('chartAria', { title })}
          className="h-auto w-full max-w-[240px] sm:max-w-[280px]"
        >
          {pieData.map((segment: d3.PieArcDatum<ChartSlice>) => {
            const isActive = hoveredSliceKey === segment.data.hover_key;
            return (
              <path
                key={`${segment.data.display_name}-${segment.index}`}
                d={
                  (isActive
                    ? activeArcGenerator(segment)
                    : arcGenerator(segment)) ?? ''
                }
                fill={colorForSlice(segment.data)}
                stroke={DONUT_SEGMENT_STROKE}
                strokeWidth={DONUT_SEGMENT_STROKE_WIDTH}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                // Not keyboard-focusable: browser focus rings clip arc paths into
                // a rectangular wedge artifact. Legend buttons handle a11y focus.
                aria-hidden="true"
                opacity={!hasHoveredSlice || isActive ? 1 : 0.48}
                className="cursor-pointer transition-opacity duration-150"
                onMouseEnter={() => setHoveredSliceKey(segment.data.hover_key)}
                onMouseLeave={() => setHoveredSliceKey(null)}
              >
                <title>{`${segment.data.display_name} — ${PERCENTAGE_FORMATTER(
                  segment.data.share_pct,
                )}% (${formatAmount(segment.data.balance, locale)})`}</title>
              </path>
            );
          })}
          <text
            textAnchor="middle"
            dominantBaseline="middle"
            y={centerSecondary ? -7 : 0}
            className="fill-foreground text-[13px] font-medium tracking-wide"
          >
            {centerPrimary}
          </text>
          {centerSecondary ? (
            <text
              textAnchor="middle"
              dominantBaseline="middle"
              y={12}
              className="fill-muted-foreground text-[11px] font-normal"
            >
              {centerSecondary}
            </text>
          ) : null}
        </svg>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-x-5 gap-y-1.5">
        {chartData.map((slice) => (
          <button
            type="button"
            key={`${slice.display_name}-${slice.address ?? 'other'}`}
            className="flex w-full cursor-pointer items-baseline justify-between gap-2 rounded-none border-0 bg-transparent px-1 py-1 text-left transition-colors duration-150 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border"
            style={{
              background:
                hoveredSliceKey === slice.hover_key
                  ? 'color-mix(in oklab, var(--space-accent, var(--muted-foreground)) 10%, transparent)'
                  : undefined,
              opacity:
                !hasHoveredSlice || hoveredSliceKey === slice.hover_key
                  ? 1
                  : 0.5,
            }}
            onMouseEnter={() => setHoveredSliceKey(slice.hover_key)}
            onMouseLeave={() => setHoveredSliceKey(null)}
            onFocus={() => setHoveredSliceKey(slice.hover_key)}
            onBlur={() => setHoveredSliceKey(null)}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: colorForSlice(slice) }}
              />
              <span className="truncate text-2 text-foreground">
                {slice.display_name}
              </span>
            </div>
            <span className="shrink-0 tabular-nums text-1 text-muted-foreground">
              {PERCENTAGE_FORMATTER(slice.share_pct)}%
              <span className="mx-1 text-border">·</span>
              {formatAmount(slice.balance, locale)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function DistributionOverTimeChart({
  spaceSlug,
  tokens,
  getAccessToken,
}: {
  spaceSlug: string;
  tokens: TokenHoldingResponse['tokens'];
  getAccessToken: (() => Promise<string | null>) | undefined;
}) {
  const tokenOptions = React.useMemo(
    () =>
      tokens.map((token) => ({
        id: token.token_address,
        label: `${token.symbol} · ${token.name}`,
        type: token.type.toLowerCase(),
      })),
    [tokens],
  );

  const [selectedToken, setSelectedToken] = React.useState<string>('');
  const [selectedMember, setSelectedMember] = React.useState<string>('all');

  React.useEffect(() => {
    if (!tokenOptions.length) {
      setSelectedToken('');
      return;
    }
    setSelectedToken((current) => {
      if (current && tokenOptions.some((option) => option.id === current)) {
        return current;
      }
      return (
        tokenOptions.find((option) => option.type.includes('utility'))?.id ??
        tokenOptions[0]!.id
      );
    });
  }, [tokenOptions]);

  const {
    data: history,
    error: historyError,
    isLoading: historyLoading,
  } = useSWR(
    selectedToken
      ? [
          'space-token-distribution-history',
          spaceSlug,
          selectedToken,
          selectedMember,
        ]
      : null,
    ([, slug, tokenAddress, memberId]) =>
      fetchDistributionHistory(slug, tokenAddress, memberId, getAccessToken)(),
    { revalidateOnFocus: true, refreshInterval: 120_000 },
  );

  React.useEffect(() => {
    if (!history?.members?.length) return;
    setSelectedMember((current) =>
      history.members.some((member) => member.id === current) ? current : 'all',
    );
  }, [history?.members]);

  const chartPoints = React.useMemo(
    () =>
      (history?.points ?? [])
        .map((point) => ({
          ...point,
          dateObj: new Date(point.date),
        }))
        .filter((point) => !Number.isNaN(point.dateObj.getTime())),
    [history?.points],
  );

  const width = Math.max(720, chartPoints.length * 24);
  const height = 300;
  const margin = { top: 14, right: 18, bottom: 46, left: 54 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  const orderedPoints = React.useMemo(
    () =>
      [...chartPoints].sort(
        (a, b) => a.dateObj.getTime() - b.dateObj.getTime(),
      ),
    [chartPoints],
  );
  const xDomain = d3.extent(orderedPoints, (point) => point.dateObj);
  const x = d3
    .scaleTime()
    .domain(
      xDomain[0] && xDomain[1]
        ? [xDomain[0], xDomain[1]]
        : [new Date(Date.now() - 86_400_000), new Date()],
    )
    .range([0, innerWidth]);
  const maxY = Math.max(1, ...orderedPoints.map((point) => point.share_pct));
  const minY = Math.min(...orderedPoints.map((point) => point.share_pct));
  const spread = Math.max(1, maxY - minY);
  const yPadding = Math.max(0.8, spread * 0.12);
  const minYWithPadding = Math.max(0, minY - yPadding);
  const y = d3
    .scaleLinear()
    .domain([minYWithPadding, maxY + yPadding])
    .nice(5)
    .range([innerHeight, 0]);
  const area = d3
    .area<(typeof orderedPoints)[number]>()
    .x((point) => x(point.dateObj))
    .y0(y(minYWithPadding))
    .y1((point) => y(point.share_pct))
    .curve(d3.curveMonotoneX);
  const line = d3
    .line<(typeof orderedPoints)[number]>()
    .x((point) => x(point.dateObj))
    .y((point) => y(point.share_pct))
    .curve(d3.curveMonotoneX);
  const gradientId = React.useId().replace(/:/g, '');
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const memberOptions = history?.members ?? [
    { id: 'all', label: tTokenHoldings('distribution.memberAll') },
  ];
  const lastPoint = orderedPoints.at(-1);
  const firstPoint = orderedPoints[0];
  const netChange =
    firstPoint && lastPoint ? lastPoint.share_pct - firstPoint.share_pct : 0;
  const netChangeSign = netChange >= 0 ? '+' : '';
  const xTickValues = React.useMemo(() => {
    if (!orderedPoints.length) return [] as Date[];
    if (orderedPoints.length <= 6) {
      return orderedPoints.map((point) => point.dateObj);
    }
    const step = Math.max(1, Math.floor((orderedPoints.length - 1) / 5));
    const ticks = orderedPoints
      .filter((_, index) => index % step === 0)
      .map((point) => point.dateObj);
    const lastDate = orderedPoints.at(-1)?.dateObj;
    if (
      lastDate &&
      !ticks.some((value) => value.getTime() === lastDate.getTime())
    ) {
      ticks.push(lastDate);
    }
    return ticks;
  }, [orderedPoints]);

  return (
    <section className={`${CHART_SECTION_CLASS} h-fit self-start`}>
      <div className="flex flex-col gap-1 pb-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <CardTitle className="text-4 font-medium tracking-tight">
              {tTokenHoldings('distribution.title')}
            </CardTitle>
            <CardDescription className="text-1 text-muted-foreground">
              {tTokenHoldings('distribution.subtitle')}
            </CardDescription>
          </div>
          <div className="flex w-full flex-row items-end justify-end gap-2 lg:w-auto">
            <label className="flex w-[160px] max-w-[160px] flex-col gap-1 text-xs text-muted-foreground">
              {tTokenHoldings('distribution.tokenLabel')}
              <select
                value={selectedToken}
                onChange={(event) => setSelectedToken(event.target.value)}
                className="h-8 rounded-none border border-border bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {tokenOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex w-[140px] max-w-[140px] flex-col gap-1 text-xs text-muted-foreground">
              {tTokenHoldings('distribution.memberLabel')}
              <select
                value={selectedMember}
                onChange={(event) => setSelectedMember(event.target.value)}
                className="h-8 rounded-none border border-border bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {memberOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
          <span className="rounded-none border border-border/60 bg-muted/40 px-2 py-1 text-muted-foreground">
            {tTokenHoldings('distribution.start')}{' '}
            {firstPoint
              ? `${PERCENTAGE_FORMATTER(firstPoint.share_pct)}%`
              : '0%'}
          </span>
          <span className="rounded-none border border-border/60 bg-muted/40 px-2 py-1 text-muted-foreground">
            {tTokenHoldings('distribution.end')}{' '}
            {lastPoint ? `${PERCENTAGE_FORMATTER(lastPoint.share_pct)}%` : '0%'}
          </span>
          <span className="rounded-none border border-border/60 bg-muted/40 px-2 py-1 text-foreground">
            {tTokenHoldings('distribution.delta')} {netChangeSign}
            {PERCENTAGE_FORMATTER(netChange)}%
          </span>
        </div>
      </div>
      <div>
        {historyLoading ? (
          <Skeleton className="h-[280px] w-full" />
        ) : historyError ? (
          <p className="text-sm text-muted-foreground">
            {tTokenHoldings('distribution.error')}
          </p>
        ) : chartPoints.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {tTokenHoldings('distribution.empty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-[320px] min-w-[620px] w-full"
            >
              <defs>
                <linearGradient
                  id={`distribution-over-time-${gradientId}`}
                  x1="0%"
                  x2="0%"
                  y1="0%"
                  y2="100%"
                >
                  <stop
                    offset="0%"
                    stopColor="color-mix(in oklab, var(--space-accent, var(--muted-foreground)) 24%, transparent)"
                  />
                  <stop
                    offset="100%"
                    stopColor="color-mix(in oklab, var(--space-accent, var(--muted-foreground)) 8%, transparent)"
                  />
                </linearGradient>
              </defs>
              <g transform={`translate(${margin.left},${margin.top})`}>
                {y.ticks(5).map((tick) => (
                  <g key={tick} transform={`translate(0,${y(tick)})`}>
                    <line
                      x1={0}
                      x2={innerWidth}
                      stroke="var(--border)"
                      strokeDasharray="2 4"
                      opacity={0.55}
                    />
                    <text
                      x={-8}
                      textAnchor="end"
                      dominantBaseline="middle"
                      className="fill-muted-foreground text-[11px]"
                    >
                      {PERCENTAGE_FORMATTER(tick)}%
                    </text>
                  </g>
                ))}

                <path
                  d={area(orderedPoints) ?? ''}
                  fill={`url(#distribution-over-time-${gradientId})`}
                  opacity={0.95}
                />
                <path
                  d={line(orderedPoints) ?? ''}
                  fill="none"
                  stroke="var(--space-accent, var(--muted-foreground))"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {orderedPoints
                  .filter(
                    (_, index) =>
                      index %
                        Math.max(1, Math.floor(orderedPoints.length / 12)) ===
                      0,
                  )
                  .map((point) => (
                    <circle
                      key={point.date}
                      cx={x(point.dateObj)}
                      cy={y(point.share_pct)}
                      r={2.4}
                      fill="var(--background)"
                      stroke="var(--space-accent, var(--muted-foreground))"
                      strokeWidth={1.25}
                    />
                  ))}

                {lastPoint ? (
                  <text
                    x={Math.min(innerWidth - 8, x(lastPoint.dateObj) + 10)}
                    y={y(lastPoint.share_pct) - 10}
                    textAnchor="start"
                    className="fill-muted-foreground text-[10px] tabular-nums"
                  >
                    {PERCENTAGE_FORMATTER(lastPoint.share_pct)}%
                  </text>
                ) : null}

                {xTickValues.map((tick) => (
                  <g
                    key={tick.toISOString()}
                    transform={`translate(${x(tick)},0)`}
                  >
                    <line
                      y1={innerHeight}
                      y2={innerHeight + 5}
                      stroke="var(--border)"
                    />
                    <text
                      y={innerHeight + 18}
                      textAnchor="middle"
                      className="fill-muted-foreground text-[11px]"
                    >
                      {d3.timeFormat('%b %d')(tick)}
                    </text>
                  </g>
                ))}

                <text
                  x={innerWidth / 2}
                  y={innerHeight + 40}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[11px]"
                >
                  {tTokenHoldings('distribution.timeAxis')}
                </text>
              </g>
            </svg>
          </div>
        )}
      </div>
    </section>
  );
}

function ProposalsPieWidget({
  data,
  embedded = false,
}: {
  data: ActivityResponse['proposals'];
  embedded?: boolean;
}) {
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const [hoveredKey, setHoveredKey] = React.useState<string | null>(null);
  const pieData = React.useMemo(
    () =>
      [
        {
          key: 'onVoting',
          label: tTokenHoldings('proposals.onVoting'),
          value: data.onVoting,
          color: PROPOSALS_COLOR_RANGE[0],
        },
        {
          key: 'accepted',
          label: tTokenHoldings('proposals.accepted'),
          value: data.accepted,
          color: PROPOSALS_COLOR_RANGE[1],
        },
        {
          key: 'refused',
          label: tTokenHoldings('proposals.refused'),
          value: data.refused,
          color: PROPOSALS_COLOR_RANGE[2],
        },
      ] as const,
    [data.accepted, data.onVoting, data.refused, tTokenHoldings],
  );

  const total = pieData.reduce((sum, item) => sum + item.value, 0);
  type ProposalSlice =
    | (typeof pieData)[number]
    | {
        key: 'empty';
        label: string;
        value: number;
        color: string;
      };
  const chartInput: ProposalSlice[] =
    total > 0
      ? [...pieData]
      : [
          {
            key: 'empty',
            label: tTokenHoldings('proposals.noData'),
            value: 1,
            color:
              'color-mix(in oklab, var(--muted-foreground) 28%, transparent)',
          },
        ];
  const arcs = d3
    .pie<ProposalSlice>()
    .value((item) => item.value)
    .padAngle(DONUT_PAD_ANGLE)
    .sort(null)(chartInput);
  const outerRadius = 108;
  const activeOuterRadius = 112;
  const innerRadius = 74;
  const arc = d3
    .arc<d3.PieArcDatum<ProposalSlice>>()
    .innerRadius(innerRadius)
    .outerRadius(outerRadius)
    .cornerRadius(DONUT_CORNER_RADIUS)
    .padAngle(DONUT_PAD_ANGLE);
  const activeArc = d3
    .arc<d3.PieArcDatum<ProposalSlice>>()
    .innerRadius(innerRadius)
    .outerRadius(activeOuterRadius)
    .cornerRadius(DONUT_CORNER_RADIUS)
    .padAngle(DONUT_PAD_ANGLE);

  const hasHover = hoveredKey !== null;
  const hovered = pieData.find((item) => item.key === hoveredKey);
  const centerPrimary = hovered ? hovered.value : total;
  const centerSecondary = hovered
    ? hovered.label
    : tTokenHoldings('proposals.title');

  return (
    <section
      className={
        embedded
          ? 'flex min-w-0 w-full flex-col'
          : `${CHART_SECTION_CLASS} h-fit w-full`
      }
    >
      <div className="flex flex-col gap-0.5 pb-3">
        <CardTitle className="text-3 font-medium tracking-tight">
          {tTokenHoldings('proposals.title')}
        </CardTitle>
        <CardDescription className="text-1 text-muted-foreground">
          {tTokenHoldings('proposals.subtitle')}
        </CardDescription>
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <div className="relative flex w-full items-center justify-center">
          <svg
            viewBox="-130 -130 260 260"
            role="img"
            aria-label={tTokenHoldings('proposals.ariaLabel')}
            className="h-auto w-full max-w-[220px]"
          >
            {arcs.map((slice, index) => {
              const isActive = total > 0 && hoveredKey === slice.data.key;
              return (
                <path
                  key={`${slice.data.key}-${index}`}
                  d={(isActive ? activeArc(slice) : arc(slice)) ?? ''}
                  fill={slice.data.color}
                  stroke={DONUT_SEGMENT_STROKE}
                  strokeWidth={DONUT_SEGMENT_STROKE_WIDTH}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  aria-hidden="true"
                  opacity={
                    total === 0 ? 0.55 : !hasHover || isActive ? 1 : 0.42
                  }
                  className={
                    total > 0
                      ? 'cursor-pointer transition-opacity duration-150'
                      : undefined
                  }
                  onMouseEnter={() => {
                    if (slice.data.key !== 'empty') {
                      setHoveredKey(slice.data.key);
                    }
                  }}
                  onMouseLeave={() => setHoveredKey(null)}
                >
                  <title>
                    {slice.data.key === 'empty'
                      ? slice.data.label
                      : `${slice.data.label} — ${slice.data.value}`}
                  </title>
                </path>
              );
            })}
            <text
              textAnchor="middle"
              dominantBaseline="middle"
              y={-8}
              className="fill-foreground text-[28px] font-medium tabular-nums tracking-tight"
            >
              {centerPrimary}
            </text>
            <text
              textAnchor="middle"
              dominantBaseline="middle"
              y={16}
              className="fill-muted-foreground text-[11px] font-normal tracking-wide"
            >
              {centerSecondary}
            </text>
          </svg>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-1">
          {pieData.map((item) => {
            const share = total > 0 ? (item.value / total) * 100 : 0;
            const isActive = hoveredKey === item.key;
            return (
              <button
                type="button"
                key={item.key}
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-none border-0 bg-transparent px-1.5 py-2 text-left transition-colors duration-150 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border"
                style={{
                  background: isActive
                    ? 'color-mix(in oklab, var(--space-accent, var(--muted-foreground)) 10%, transparent)'
                    : undefined,
                  opacity: !hasHover || isActive ? 1 : 0.5,
                }}
                onMouseEnter={() => setHoveredKey(item.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onFocus={() => setHoveredKey(item.key)}
                onBlur={() => setHoveredKey(null)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-[2px]"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate text-2 text-foreground">
                    {item.label}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-1 text-muted-foreground">
                  <span className="text-2 font-medium text-foreground">
                    {item.value}
                  </span>
                  <span className="mx-1 text-border">·</span>
                  {PERCENTAGE_FORMATTER(share)}%
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function MembersEvolutionWidget({
  monthly,
  locale,
  embedded = false,
}: {
  monthly: ActivityResponse['members']['monthly'];
  locale: string;
  embedded?: boolean;
}) {
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const gradientId = React.useId().replace(/:/g, '');
  const [hoveredMonth, setHoveredMonth] = React.useState<string | null>(null);
  const chartMonthly = React.useMemo(
    () => withMembersChartBaseline(monthly),
    [monthly],
  );
  const maxValue = React.useMemo(
    () =>
      Math.max(
        1,
        ...chartMonthly.map((item) => Math.max(item.people, item.spaces)),
      ),
    [chartMonthly],
  );
  const totals = React.useMemo(() => {
    const last = chartMonthly.at(-1);
    const first = chartMonthly[0];
    return {
      people: Math.round(last?.people ?? 0),
      spaces: Math.round(last?.spaces ?? 0),
      deltaPeople: Math.round((last?.people ?? 0) - (first?.people ?? 0)),
      deltaSpaces: Math.round((last?.spaces ?? 0) - (first?.spaces ?? 0)),
    };
  }, [chartMonthly]);

  const width = 760;
  // Slightly taller viewBox so the rail card chart is not a flat strip.
  const height = 380;
  const margin = { top: 16, right: 28, bottom: 36, left: 36 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  const x = d3
    .scalePoint<string>()
    .domain(chartMonthly.map((item) => item.month))
    .range([0, innerWidth])
    // Few months need less padding or the line sits in a narrow middle band.
    .padding(chartMonthly.length <= 3 ? 0.12 : 0.35);
  // Linear axis — sqrt left a huge empty band under flat mid-size counts.
  const y = d3
    .scaleLinear()
    .domain([0, maxValue])
    .range([innerHeight, 0])
    .nice();
  const memberAxisTicks = React.useMemo(() => {
    if (maxValue <= 6) {
      return Array.from({ length: maxValue + 1 }, (_, index) => index);
    }
    const step = Math.max(1, Math.ceil(maxValue / 4));
    const ticks: number[] = [];
    for (let value = 0; value <= maxValue; value += step) {
      ticks.push(value);
    }
    if (ticks[ticks.length - 1] !== maxValue) {
      ticks.push(maxValue);
    }
    return ticks;
  }, [maxValue]);

  const linePeople = d3
    .line<MembersMonthlyPoint>()
    .x((item) => x(item.month) ?? 0)
    .y((item) => y(item.people))
    .curve(d3.curveMonotoneX);
  const lineSpaces = d3
    .line<MembersMonthlyPoint>()
    .x((item) => x(item.month) ?? 0)
    .y((item) => y(item.spaces))
    .curve(d3.curveMonotoneX);
  const areaPeople = d3
    .area<MembersMonthlyPoint>()
    .x((item) => x(item.month) ?? 0)
    .y0(innerHeight)
    .y1((item) => y(item.people))
    .curve(d3.curveMonotoneX);

  const hovered = chartMonthly.find((item) => item.month === hoveredMonth);
  const lastPoint = chartMonthly.at(-1);
  const formatDelta = (value: number) => `${value >= 0 ? '+' : ''}${value}`;

  return (
    <section
      className={
        embedded
          ? 'flex min-w-0 flex-col'
          : `${CHART_SECTION_CLASS} h-fit self-start`
      }
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pb-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <CardTitle className="text-3 font-medium tracking-tight">
            {tTokenHoldings('members.title')}
          </CardTitle>
          <CardDescription className="text-1 text-muted-foreground">
            {tTokenHoldings('members.subtitle')}
          </CardDescription>
        </div>
        <div className="flex shrink-0 flex-wrap items-baseline gap-x-4 gap-y-1 text-1">
          <span className="inline-flex items-baseline gap-1.5 tabular-nums">
            <span
              className="mb-0.5 h-0.5 w-3 shrink-0 self-center"
              style={{ background: MEMBERS_COLOR_RANGE.people }}
              aria-hidden
            />
            <span className="text-muted-foreground">
              {tTokenHoldings('members.people')}
            </span>
            <span className="text-2 font-medium text-foreground">
              {totals.people}
            </span>
            <span className="text-muted-foreground">
              ({formatDelta(totals.deltaPeople)})
            </span>
          </span>
          <span className="inline-flex items-baseline gap-1.5 tabular-nums">
            <span
              className="mb-0.5 h-0.5 w-3 shrink-0 self-center opacity-90"
              style={{
                background: `repeating-linear-gradient(90deg, ${MEMBERS_COLOR_RANGE.spaces} 0 2px, transparent 2px 4px)`,
              }}
              aria-hidden
            />
            <span className="text-muted-foreground">
              {tTokenHoldings('members.spaces')}
            </span>
            <span className="text-2 font-medium text-foreground">
              {totals.spaces}
            </span>
            <span className="text-muted-foreground">
              ({formatDelta(totals.deltaSpaces)})
            </span>
          </span>
        </div>
      </div>

      <div className="relative w-full">
        {/* Width-led SVG — fixed height + meet left empty side bands on wide cards. */}
        <div className="w-full">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-auto w-full"
            role="img"
            aria-label={tTokenHoldings('members.subtitle')}
          >
            <defs>
              <linearGradient
                id={`members-people-fill-${gradientId}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop
                  offset="0%"
                  stopColor={MEMBERS_COLOR_RANGE.people}
                  stopOpacity={0.28}
                />
                <stop
                  offset="100%"
                  stopColor={MEMBERS_COLOR_RANGE.people}
                  stopOpacity={0.02}
                />
              </linearGradient>
            </defs>
            <g transform={`translate(${margin.left},${margin.top})`}>
              {memberAxisTicks.map((tick) => (
                <g key={tick} transform={`translate(0,${y(tick)})`}>
                  <line
                    x1={0}
                    x2={innerWidth}
                    stroke="var(--border)"
                    strokeDasharray={tick === 0 ? undefined : '2 5'}
                    opacity={tick === 0 ? 0.7 : 0.4}
                  />
                  <text
                    x={-8}
                    textAnchor="end"
                    dominantBaseline="middle"
                    className="fill-muted-foreground text-[10px] tabular-nums"
                  >
                    {Math.round(tick)}
                  </text>
                </g>
              ))}

              <path
                d={areaPeople(chartMonthly) ?? ''}
                fill={`url(#members-people-fill-${gradientId})`}
              />
              <path
                d={linePeople(chartMonthly) ?? ''}
                fill="none"
                stroke={MEMBERS_COLOR_RANGE.people}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={lineSpaces(chartMonthly) ?? ''}
                fill="none"
                stroke={MEMBERS_COLOR_RANGE.spaces}
                strokeWidth={1.6}
                strokeDasharray="4 3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.92}
              />

              {hovered ? (
                <line
                  x1={x(hovered.month) ?? 0}
                  x2={x(hovered.month) ?? 0}
                  y1={0}
                  y2={innerHeight}
                  stroke="var(--border)"
                  strokeWidth={1}
                  opacity={0.85}
                />
              ) : null}

              {chartMonthly.map((item, index) => {
                const monthX = x(item.month) ?? 0;
                const peopleY = y(item.people);
                const spacesY = y(item.spaces);
                const isLast = index === chartMonthly.length - 1;
                const isHovered = hoveredMonth === item.month;
                const showPeopleDot = isLast || isHovered || item.people > 0;
                const showSpacesDot = isLast || isHovered || item.spaces > 0;
                return (
                  <g key={item.month}>
                    {showPeopleDot ? (
                      <circle
                        cx={monthX}
                        cy={peopleY}
                        r={isHovered || isLast ? 4 : 2.75}
                        fill="var(--background)"
                        stroke={MEMBERS_COLOR_RANGE.people}
                        strokeWidth={1.6}
                      />
                    ) : null}
                    {showSpacesDot ? (
                      <circle
                        cx={monthX}
                        cy={spacesY}
                        r={isHovered || isLast ? 3.25 : 2.25}
                        fill="var(--background)"
                        stroke={MEMBERS_COLOR_RANGE.spaces}
                        strokeWidth={1.35}
                      />
                    ) : null}
                    <text
                      x={monthX}
                      y={innerHeight + 18}
                      textAnchor="middle"
                      className={
                        isHovered
                          ? 'fill-foreground text-[10px] font-medium'
                          : 'fill-muted-foreground text-[10px]'
                      }
                    >
                      {formatMonthLabel(item.month, locale)}
                    </text>
                    <rect
                      x={monthX - innerWidth / (chartMonthly.length * 2)}
                      y={0}
                      width={Math.max(
                        24,
                        innerWidth / Math.max(chartMonthly.length, 1),
                      )}
                      height={innerHeight}
                      fill="transparent"
                      className="cursor-crosshair"
                      onMouseEnter={() => setHoveredMonth(item.month)}
                      onMouseLeave={() => setHoveredMonth(null)}
                    />
                  </g>
                );
              })}

              {lastPoint && !hovered ? (
                <text
                  x={(x(lastPoint.month) ?? 0) + 8}
                  y={y(lastPoint.people)}
                  dominantBaseline="middle"
                  className="fill-foreground text-[11px] font-medium tabular-nums"
                >
                  {Math.round(lastPoint.people)}
                </text>
              ) : null}
            </g>
          </svg>
        </div>

        {hovered ? (
          <div className="pointer-events-none absolute end-0 top-0 border border-border bg-background/90 px-2.5 py-1.5 text-1 shadow-sm backdrop-blur-sm">
            <div className="mb-1 font-medium text-foreground">
              {formatMonthLabel(hovered.month, locale)}
            </div>
            <div className="flex flex-col gap-0.5 tabular-nums text-muted-foreground">
              <span>
                <span className="text-foreground">
                  {Math.round(hovered.people)}
                </span>{' '}
                {tTokenHoldings('members.people')}
              </span>
              <span>
                <span className="text-foreground">
                  {Math.round(hovered.spaces)}
                </span>{' '}
                {tTokenHoldings('members.spaces')}
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

const ATTENTION_BANDS = ['hot', 'rising', 'quiet', 'cold'] as const;
type AttentionBand = (typeof ATTENTION_BANDS)[number];

function attentionScoreForActivity(signal: {
  messages?: number;
  net_vote_count?: number;
}): number {
  return (
    Math.max(0, signal.net_vote_count ?? 0) + Math.max(0, signal.messages ?? 0)
  );
}

function attentionBandForScore(score: number, peak: number): AttentionBand {
  if (peak <= 0 || score <= 0) return 'cold';
  const ratio = score / peak;
  if (ratio >= 0.75) return 'hot';
  if (ratio >= 0.4) return 'rising';
  return 'quiet';
}

function SignalsPulseMapWidget({
  signals,
}: {
  signals: ActivityResponse['signals'];
}) {
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const [selectedTags, setSelectedTags] = React.useState<string[]>([]);
  const attentionRows = ATTENTION_BANDS;
  const filteredSignals = React.useMemo(() => {
    if (!selectedTags.length) return signals.items;
    return signals.items.filter((item) =>
      selectedTags.every((tag) => item.tags.includes(tag)),
    );
  }, [selectedTags, signals.items]);
  const validSignals = React.useMemo(() => {
    const scored = filteredSignals
      .map((signal) => ({
        ...signal,
        timestamp: new Date(signal.created_at).getTime(),
        score: attentionScoreForActivity(signal),
      }))
      .filter((signal) => Number.isFinite(signal.timestamp));
    const peak = Math.max(0, ...scored.map((signal) => signal.score));
    return scored.map((signal) => ({
      ...signal,
      attentionKey: attentionBandForScore(signal.score, peak),
    }));
  }, [filteredSignals]);
  const bucketCount = 6;
  const width = 760;
  const height = 360;
  const margin = { top: 28, right: 16, bottom: 54, left: 96 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  const recencyExtent = React.useMemo(
    () => d3.extent(validSignals, (signal) => signal.timestamp),
    [validSignals],
  );
  const recentTs =
    recencyExtent[1] ?? recencyExtent[0] ?? Date.now() + 3_600_000;
  const oldestTs = recencyExtent[0] ?? Date.now();
  const recencySpan = Math.max(1, recentTs - oldestTs);
  const bucketIndexByTimestamp = React.useCallback(
    (timestamp: number): number => {
      const ageRatio = (recentTs - timestamp) / recencySpan;
      return Math.max(
        0,
        Math.min(bucketCount - 1, Math.floor(ageRatio * bucketCount)),
      );
    },
    [recentTs, recencySpan],
  );

  const matrix = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const attention of attentionRows) {
      for (let bucketIndex = 0; bucketIndex < bucketCount; bucketIndex += 1) {
        counts.set(`${attention}|${bucketIndex}`, 0);
      }
    }

    for (const signal of validSignals) {
      const bucketIndex = bucketIndexByTimestamp(signal.timestamp);
      const key = `${signal.attentionKey}|${bucketIndex}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [attentionRows, bucketCount, bucketIndexByTimestamp, validSignals]);

  const maxCellCount = React.useMemo(
    () => Math.max(1, ...Array.from(matrix.values())),
    [matrix],
  );
  const cellOpacity = d3
    .scaleLinear()
    .domain([0, maxCellCount])
    .range([0.08, 0.9]);
  const x = d3
    .scaleBand<number>()
    .domain(d3.range(bucketCount))
    .range([innerWidth, 0])
    .paddingInner(0.14)
    .paddingOuter(0.02);
  const y = d3
    .scalePoint<string>()
    .domain([...attentionRows])
    .range([0, innerHeight])
    .padding(0.5);
  const yBand = d3
    .scaleBand<string>()
    .domain([...attentionRows])
    .range([0, innerHeight])
    .paddingInner(0.18)
    .paddingOuter(0.08);

  const attentionLabel = (attention: AttentionBand) => {
    if (attention === 'hot') return tTokenHoldings('signals.attentionHot');
    if (attention === 'rising')
      return tTokenHoldings('signals.attentionRising');
    if (attention === 'quiet') return tTokenHoldings('signals.attentionQuiet');
    return tTokenHoldings('signals.attentionCold');
  };

  return (
    <section className={CHART_SECTION_CLASS}>
      <div className="flex flex-col gap-1 pb-3">
        <CardTitle className="text-lg">
          {tTokenHoldings('signals.title')}
        </CardTitle>
        <CardDescription className="text-xs">
          {tTokenHoldings('signals.subtitle')}
        </CardDescription>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className="rounded-none border border-border/60 bg-muted/40 px-2 py-1">
            {tTokenHoldings('signals.count')} {validSignals.length}
          </span>
          <span className="rounded-none border border-border/60 bg-muted/40 px-2 py-1">
            {tTokenHoldings('signals.peakCell')} {maxCellCount}
          </span>
        </div>
        {signals.tags.length ? (
          <div className="flex flex-wrap gap-2">
            {signals.tags.map((tag) => {
              const selected = selectedTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setSelectedTags((current) =>
                      selected
                        ? current.filter((item) => item !== tag)
                        : [...current, tag],
                    )
                  }
                  className="rounded-none border border-border px-2.5 py-1 text-xs text-foreground/85 transition hover:border-foreground/30"
                  style={{
                    background: selected
                      ? 'color-mix(in oklab, var(--space-accent, var(--muted-foreground)) 20%, transparent)'
                      : 'transparent',
                  }}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <div className="min-h-[360px]">
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-[320px] min-w-[680px] w-full sm:h-[340px]"
          >
            <g transform={`translate(${margin.left},${margin.top})`}>
              {attentionRows.map((attention) => {
                const rowY = yBand(attention) ?? 0;
                return (
                  <g key={attention}>
                    <line
                      x1={0}
                      y1={rowY + (yBand.bandwidth() ?? 0)}
                      x2={innerWidth}
                      y2={rowY + (yBand.bandwidth() ?? 0)}
                      stroke="var(--border)"
                      strokeDasharray="2 4"
                      opacity={0.45}
                    />
                    <text
                      x={-10}
                      y={y(attention) ?? rowY}
                      textAnchor="end"
                      dominantBaseline="middle"
                      className="fill-muted-foreground text-[13px] font-medium"
                    >
                      {attentionLabel(attention)}
                    </text>
                  </g>
                );
              })}

              {attentionRows.flatMap((attention) =>
                d3.range(bucketCount).map((bucketIndex) => {
                  const key = `${attention}|${bucketIndex}`;
                  const count = matrix.get(key) ?? 0;
                  const cellX = x(bucketIndex) ?? 0;
                  const cellY = yBand(attention) ?? 0;
                  const bandwidth = x.bandwidth();
                  const bandheight = yBand.bandwidth();
                  const labelColor =
                    count >= Math.max(2, Math.ceil(maxCellCount * 0.52))
                      ? 'var(--background)'
                      : 'var(--foreground)';
                  const rangeStartPct = Math.round(
                    (bucketIndex / bucketCount) * 100,
                  );
                  const rangeEndPct = Math.round(
                    ((bucketIndex + 1) / bucketCount) * 100,
                  );
                  return (
                    <g key={`${attention}-${bucketIndex}`}>
                      <rect
                        x={cellX}
                        y={cellY}
                        width={bandwidth}
                        height={bandheight}
                        rx={0}
                        fill="var(--space-accent, var(--muted-foreground))"
                        opacity={cellOpacity(count)}
                        stroke="var(--border)"
                        strokeOpacity={0.32}
                      >
                        <title>
                          {tTokenHoldings('signals.cellTitle', {
                            attention: attentionLabel(attention),
                            count,
                            start: rangeStartPct,
                            end: rangeEndPct,
                          })}
                        </title>
                      </rect>
                      {count > 0 ? (
                        <text
                          x={cellX + bandwidth / 2}
                          y={cellY + bandheight / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          className="text-[13px] font-semibold"
                          fill={labelColor}
                        >
                          {count}
                        </text>
                      ) : null}
                    </g>
                  );
                }),
              )}

              {d3.range(bucketCount).map((bucketIndex) => {
                const cellX = x(bucketIndex) ?? 0;
                const label =
                  bucketIndex === 0
                    ? tTokenHoldings('signals.recent')
                    : bucketIndex === bucketCount - 1
                    ? tTokenHoldings('signals.older')
                    : '';
                return (
                  <g key={`tick-${bucketIndex}`}>
                    <line
                      x1={cellX + x.bandwidth() / 2}
                      y1={innerHeight}
                      x2={cellX + x.bandwidth() / 2}
                      y2={innerHeight + 5}
                      stroke="var(--border)"
                    />
                    <text
                      x={cellX + x.bandwidth() / 2}
                      y={innerHeight + 18}
                      textAnchor="middle"
                      className="fill-muted-foreground text-[11px]"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2 text-[11px] text-muted-foreground">
          <span>{tTokenHoldings('signals.lowActivity')}</span>
          <span className="h-2 w-14 rounded-none bg-[color-mix(in_oklab,var(--space-accent,var(--muted-foreground))_20%,transparent)]" />
          <span className="h-2 w-14 rounded-none bg-[var(--space-accent,var(--muted-foreground))]" />
          <span>{tTokenHoldings('signals.highActivity')}</span>
        </div>
      </div>
    </section>
  );
}

export function SpaceTokenHolderDiagrams({
  spaceSlug,
  /** One column of holder cards — side-by-side tokens were too noisy. */
  stacked = true,
  /** When false, the parent section owns Export in its header. */
  showExport = true,
  /**
   * Optional chrome (title / export / open) rendered only when there is at
   * least one token tile — keeps the overview free of empty section shells.
   */
  sectionHeader = null,
}: {
  spaceSlug: string;
  stacked?: boolean;
  showExport?: boolean;
  sectionHeader?: React.ReactNode;
}) {
  const { getAccessToken, isAuthenticated, isAuthLoading, accessTokenReady } =
    useAccessTokenReady();
  const locale = useLocale();
  const tAgreementFlow = useTranslations('AgreementFlow');
  const tCommon = useTranslations('Common');
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const portalStyles = useSpaceAccentPortalStyles();
  const spaceAccent = (
    portalStyles as Record<string, string | number | undefined>
  )['--space-accent'];
  const chartStyle = {
    ...SPACE_CHART_PALETTE_STYLE,
    ...(typeof spaceAccent === 'string' && spaceAccent
      ? { '--space-accent': spaceAccent }
      : null),
  } as React.CSSProperties;
  const authReady = !isAuthLoading && accessTokenReady;
  const authKey = isAuthenticated ? 'auth' : 'anon';
  const { data, error, isLoading } = useSWR(
    authReady ? ['space-token-holdings-home', spaceSlug, authKey] : null,
    createTokenHoldingsFetcher(spaceSlug, getAccessToken),
    { revalidateOnFocus: true, refreshInterval: 60_000 },
  );
  const holdingsLoading = !authReady || isLoading;
  const getTokenTypeLabel = React.useCallback(
    (type: string) => {
      const translationKey = `plugins.issueNewToken.general.tokenTypeOptions.${type}.label`;
      try {
        const translated = tAgreementFlow(
          translationKey as Parameters<typeof tAgreementFlow>[0],
        );
        if (isLikelyI18nKey(translated)) {
          return prettifyTokenType(type);
        }
        return capitalizeWords(translated);
      } catch {
        return prettifyTokenType(type);
      }
    },
    [tAgreementFlow],
  );

  if (holdingsLoading) return null;
  if (error) {
    return (
      <section
        className="flex min-w-0 flex-col gap-4"
        aria-labelledby={
          sectionHeader ? 'space-overview-token-holdings-title' : undefined
        }
      >
        {sectionHeader}
        <div className={`${CHART_SECTION_CLASS} gap-1`}>
          <CardTitle>
            {error instanceof TokenHoldingsFetchError &&
            (error.code === 'access_denied' || error.status === 401)
              ? tTokenHoldings('error.accessDeniedTitle')
              : tTokenHoldings('error.title')}
          </CardTitle>
          <CardDescription>
            {error instanceof TokenHoldingsFetchError &&
            (error.code === 'access_denied' || error.status === 401)
              ? tTokenHoldings('error.accessDeniedDescription')
              : tTokenHoldings('error.description')}
          </CardDescription>
        </div>
      </section>
    );
  }
  const visibleTokens = (data?.tokens ?? []).filter(tokenHasVisibleHoldings);
  if (visibleTokens.length === 0) return null;
  const multiHoldings = !stacked && visibleTokens.length > 1;

  return (
    <section
      className="@container/holdings flex min-w-0 flex-col gap-4"
      style={chartStyle}
      aria-labelledby={
        sectionHeader ? 'space-overview-token-holdings-title' : undefined
      }
    >
      {sectionHeader}
      {showExport ? (
        <div className="flex justify-end">
          <ExportTokenHoldersButton
            spaceSlug={spaceSlug}
            getAccessToken={getAccessToken}
          />
        </div>
      ) : null}
      <div
        className={
          multiHoldings
            ? // Container width, not viewport — a docked chat/AI panel shrinks
              // the main column and must collapse to one card sooner than md.
              // Odd last card (1, 3, 5…) spans the full row.
              'grid min-w-0 grid-cols-1 items-start gap-4 @min-[40rem]/holdings:grid-cols-2 @min-[40rem]/holdings:[&>:last-child:nth-child(odd)]:col-span-2'
            : 'grid min-w-0 grid-cols-1 items-start gap-4'
        }
      >
        {visibleTokens.map((token) => {
          const showSymbolSubtitle =
            token.symbol.trim().toLowerCase() !==
            token.name.trim().toLowerCase();
          return (
            <section
              key={token.token_address}
              className={`${CHART_SECTION_CLASS} h-fit w-full ${
                multiHoldings ? 'self-start' : ''
              }`}
            >
              <div className="flex flex-col gap-2 pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <CardTitle className="truncate text-4 font-medium tracking-tight">
                        {token.name}
                      </CardTitle>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label={tTokenHoldings('tokenDetailsAria', {
                              tokenName: token.name,
                            })}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-chrome text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <CircleHelp className="h-3.5 w-3.5" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent
                          side="top"
                          className="max-w-xs text-xs leading-relaxed"
                        >
                          <div className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1">
                            <span className="text-muted-foreground">
                              {tTokenHoldings('tooltip.totalSupply')}
                            </span>
                            <span>
                              {formatAmount(token.total_supply, locale)}
                            </span>
                            <span className="text-muted-foreground">
                              {tCommon('Treasury')}
                            </span>
                            <span>
                              {formatAmount(token.treasury_balance, locale)}
                            </span>
                            <span className="text-muted-foreground">
                              {tTokenHoldings('tooltip.other')}
                            </span>
                            <span>
                              {formatAmount(token.other_balance, locale)}
                            </span>
                            <span className="text-muted-foreground">
                              {tTokenHoldings('tooltip.address')}
                            </span>
                            <span className="break-all font-mono">
                              {token.token_address}
                            </span>
                          </div>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    {showSymbolSubtitle ? (
                      <CardDescription className="text-1 uppercase tracking-wide text-muted-foreground">
                        {token.symbol}
                      </CardDescription>
                    ) : null}
                  </div>
                  <Badge
                    variant="outline"
                    className="shrink-0 rounded-none border-border/70 px-1.5 py-0.5 text-1 font-normal text-muted-foreground"
                  >
                    {getTokenTypeLabel(token.type)}
                  </Badge>
                </div>
              </div>
              <div className="flex min-w-0 flex-col">
                <TokenDonutChart title={token.symbol} slices={token.holdings} />
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}

export function SpaceGovernanceCharts({
  spaceSlug,
  /** Stack members above proposals — side-by-side was cramped and broke the pie. */
  stacked = true,
}: {
  spaceSlug: string;
  stacked?: boolean;
}) {
  const { getAccessToken, isAuthenticated, isAuthLoading, accessTokenReady } =
    useAccessTokenReady();
  const locale = useLocale();
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const portalStyles = useSpaceAccentPortalStyles();
  const spaceAccent = (
    portalStyles as Record<string, string | number | undefined>
  )['--space-accent'];
  const chartStyle = {
    ...SPACE_CHART_PALETTE_STYLE,
    ...(typeof spaceAccent === 'string' && spaceAccent
      ? { '--space-accent': spaceAccent }
      : null),
  } as React.CSSProperties;
  const authReady = !isAuthLoading && accessTokenReady;
  const authKey = isAuthenticated ? 'auth' : 'anon';
  const {
    data: activityData,
    error: activityError,
    isLoading: activityLoadingRaw,
  } = useSWR(
    authReady ? ['space-overview-activity-home', spaceSlug, authKey] : null,
    fetchOverviewActivity(spaceSlug, getAccessToken),
    { revalidateOnFocus: true, refreshInterval: 120_000 },
  );
  const activityLoading = !authReady || activityLoadingRaw;

  if (activityLoading) return null;
  if (activityError) {
    return (
      <p className="text-1 text-muted-foreground" style={chartStyle}>
        {tTokenHoldings('activity.error')}
      </p>
    );
  }
  if (!activityData) return null;

  return (
    <div
      className={
        stacked
          ? 'flex min-w-0 flex-col items-stretch gap-4'
          : 'grid min-w-0 items-start gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]'
      }
      style={chartStyle}
    >
      <MembersEvolutionWidget
        monthly={activityData.members.monthly}
        locale={locale}
      />
      <ProposalsPieWidget data={activityData.proposals} />
    </div>
  );
}

export function HomeTokenHoldingsDashboard({
  spaceSlug,
}: {
  spaceSlug: string;
}) {
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const showPayingSpaces = isPayingSpacesDashboardEnabled({ slug: spaceSlug });

  if (!showPayingSpaces) return null;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <DashboardSectionTitle>
          {tTokenHoldings('filters.payingSpaces')}
        </DashboardSectionTitle>
        <PayingSpacesDashboard spaceSlug={spaceSlug} />
      </section>
    </div>
  );
}
