'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import useSWR from 'swr';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  useFindCoherences,
  useMe,
  useSpaceBySlug,
} from '@hypha-platform/core/client';
import {
  overviewOpeningLoads,
  resolveSpaceOverviewLabel,
  shouldShowOverviewPeopleTitle,
  visibleOverviewMainSections,
  visibleOverviewRailSections,
  visibleOverviewSections,
  type SpaceOverviewSectionKey,
  type SpaceScreenLayoutInput,
} from '@hypha-platform/core/space/screen-layout';
import { cn } from '@hypha-platform/ui-utils';
import {
  PersonAvatar,
  SPACE_SECTION_NAV_ICONS,
  getSignalPath,
  sortByMostRecentlyActive,
  useAiAskEnabled,
  useAiPanel,
  useChainScrollAtEdge,
  useMemberDirectoryConnect,
  useMemberPresence,
  SignalCategoryTag,
  SpaceAttention,
  SpaceOverviewLead,
  fillSpaceNounTemplate,
  useSpaceDocumentsWithStatuses,
  useSpaceNoun,
} from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import { Tooltip, TooltipContent, TooltipTrigger } from '@hypha-platform/ui';
import { EcosystemDiagram } from '@web/components/ecosystem-diagram';
import { useBootHold } from '@hypha-platform/epics/boot-hold';
import { useMembers } from '@web/hooks/use-members';

import { ExportTokenHoldersButton } from './export-token-holders-button';
import { HomeTokenHoldingsDashboardLazy } from './home-token-holdings-dashboard-lazy';
import { OVERVIEW_COLUMN_CHILD_LAYOUT } from './overview-column-layout';
import {
  OVERVIEW_MAIN_SECTION_GAP_CLASS,
  OVERVIEW_RAIL_SECTION_GAP_CLASS,
} from './overview-spacing';
import { OverviewLiquidTreasuryWidget } from './overview-liquid-treasury-widget';
import { OverviewMissionWidget } from './overview-mission-widget';
import { OverviewStatsWidget } from './overview-stats-widget';
import { OverviewSectionHeader } from './overview-ops-chrome';
import { OverviewQuestsWidget } from './overview-quests-widget';
import { OverviewCoreContributorsWidget } from './overview-core-contributors-widget';
import { OverviewTopSignalsWidget } from './overview-top-signals-widget';
import { OverviewTreasuryStrip } from './overview-treasury-strip';
import { OverviewUpcomingCallsWidget } from './overview-upcoming-calls-widget';
import { SignalHeatMaps } from './signal-heat-map';
import { SpaceActivityList } from './space-activity';
import {
  mapSpaceTreasuryAssets,
  type SpaceTreasuryAsset,
} from './space-treasury-assets';
import './space-dashboard-surface.css';

const SpaceGovernanceCharts = dynamic(
  () =>
    import('./home-token-holdings-dashboard').then(
      (mod) => mod.SpaceGovernanceCharts,
    ),
  { ssr: false },
);

const SpaceTokenHolderDiagrams = dynamic(
  () =>
    import('./home-token-holdings-dashboard').then(
      (mod) => mod.SpaceTokenHolderDiagrams,
    ),
  { ssr: false },
);

const VISIBLE_MEMBERS = 8;
/** One roster request. Walking every page recomputed the full roster each time. */
const OPENING_MEMBER_PAGE = 48;
const OPENING_SIGNAL_PAGE = 12;
/** Matches the signal strip: a hung roster must not pin the splash. */
const OPENING_HOLD_MS = 20_000;
/** Matches PersonAvatar size="chat" (h-10). */
const PORTRAIT_PX = 40;
/** Tailwind `gap-3` between faces. */
const PORTRAIT_GAP_PX = 12;

/** How many face slots fit in `widthPx`, leaving room for a +N chip when needed. */
function memberFacesThatFit(widthPx: number, total: number): number {
  if (total <= 0) return 0;
  if (!(widthPx > 0)) return Math.min(VISIBLE_MEMBERS, total);
  const slot = PORTRAIT_PX + PORTRAIT_GAP_PX;
  const maxSlots = Math.max(1, Math.floor((widthPx + PORTRAIT_GAP_PX) / slot));
  if (total <= maxSlots) return Math.min(VISIBLE_MEMBERS, total);
  // Reserve one slot for +N so the strip never wraps to a second line.
  return Math.max(0, Math.min(VISIBLE_MEMBERS, maxSlots - 1, total - 1));
}
/** A week or more away is enough for a warm welcome back. No judgment. */
const LONG_ABSENCE_MS = 7 * 24 * 60 * 60 * 1000;

function readMenuTopPx(): number {
  if (typeof document === 'undefined') return 70;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(
    '--menu-top-height',
  );
  const n = parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : 70;
}

function visitStorageKey(personSlug: string, spaceSlug: string) {
  return `hypha.space-dashboard-visit:${personSlug}:${spaceSlug}`;
}

function readStoredVisit(key: string): Date | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
  } catch {
    return null;
  }
}

function writeStoredVisit(key: string, date: Date) {
  try {
    window.localStorage.setItem(key, date.toISOString());
  } catch {
    // Private mode or quota — skip quietly.
  }
}

type Situation = 'back' | 'vote' | 'risk' | 'tension' | 'fresh' | 'quiet';

const GREETING = {
  back: ['greetingBackA', 'greetingBackB'],
  vote: ['greetingVoteA', 'greetingVoteB'],
  risk: ['greetingRiskA', 'greetingRiskB'],
  tension: ['greetingTensionA', 'greetingTensionB'],
  fresh: ['greetingFreshA', 'greetingFreshB'],
  quiet: ['greetingQuietA', 'greetingQuietB'],
} as const;

function turnStorageKey(personSlug: string, spaceSlug: string) {
  return `${visitStorageKey(personSlug, spaceSlug)}:turn`;
}

function readTurn(key: string) {
  try {
    const value = Number(window.localStorage.getItem(key) ?? '0');
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

function writeTurn(key: string, turn: number) {
  try {
    window.localStorage.setItem(key, String(turn));
  } catch {
    // Private mode or quota — skip quietly.
  }
}

/** Survives a strict-mode remount so the briefing is not saved before it is read. */
const visitSnapshots = new Map<
  string,
  { previous: Date | null; turn: number }
>();
let visitGuard: string | null = null;

function stampOf(value: string | Date | null | undefined) {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function SpaceMemberCircles({
  people,
  membersHref,
  title,
  total,
  loading = false,
  showTitle = false,
}: {
  people: Array<{
    id: number;
    slug?: string | null;
    avatarUrl?: string | null;
    name?: string | null;
    surname?: string | null;
    nickname?: string | null;
  }>;
  membersHref: string;
  title: string;
  /** Full roster size, so +N is right without downloading every page. */
  total?: number;
  /** Skeleton faces while the roster is loading. */
  loading?: boolean;
  /** Visible heading when this widget is not first in the overview layout. */
  showTitle?: boolean;
}) {
  const t = useTranslations('OverviewOps');
  const { person: me } = useMe();
  const { openChat, notice } = useMemberDirectoryConnect(people);
  // Presence is only needed to order and mark the strip — not the full roster.
  const presenceIds = useMemo(
    () => people.slice(0, VISIBLE_MEMBERS * 3).map((person) => person.id),
    [people],
  );
  const { presenceById, lastActiveById } = useMemberPresence(presenceIds);

  // Paint faces as soon as the roster is known. Presence dots and most-active
  // order fill in when Matrix answers — waiting on that left an empty strip.
  const ordered = useMemo(
    () => sortByMostRecentlyActive(people, presenceById, lastActiveById),
    [people, presenceById, lastActiveById],
  );
  const listRef = useRef<HTMLUListElement>(null);
  const [fitCount, setFitCount] = useState(() =>
    Math.min(VISIBLE_MEMBERS, ordered.length),
  );

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => {
      setFitCount(memberFacesThatFit(el.clientWidth, ordered.length));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ordered.length]);

  const visible = ordered.slice(0, fitCount);
  const rosterTotal = total ?? ordered.length;
  const rest = Math.max(0, rosterTotal - visible.length);

  const faces = loading ? (
    <div
      className="flex max-w-full flex-nowrap gap-3 overflow-hidden"
      aria-hidden
    >
      {Array.from({ length: 5 }, (_, index) => (
        <span
          key={index}
          className="shrink-0 animate-pulse rounded-full bg-neutral-3"
          style={{ width: PORTRAIT_PX, height: PORTRAIT_PX }}
        />
      ))}
    </div>
  ) : (
    <ul
      ref={listRef}
      className="flex max-w-full flex-nowrap items-center gap-3 overflow-hidden"
    >
      {visible.map((person) => {
        const name = personLabel(person);
        const presence = presenceById.get(person.id) ?? 'offline';
        const around = presence === 'active' || presence === 'idle';
        const canChat = person.id !== me?.id;
        return (
          <li key={person.id} className="flex shrink-0 items-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <button
                    type="button"
                    disabled={!canChat}
                    aria-label={name}
                    className="inline-flex rounded-full disabled:cursor-default"
                    onClick={() => {
                      if (!canChat) return;
                      void openChat(person);
                    }}
                  >
                    <span className="inline-flex rounded-full">
                      <PersonAvatar
                        avatarSrc={person.avatarUrl ?? undefined}
                        userName={name}
                        size="chat"
                        shape="circle"
                        personId={person.id}
                        presence={presence}
                      />
                    </span>
                  </button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">
                {around ? `${name}. ${t('connectedNow')}` : name}
              </TooltipContent>
            </Tooltip>
          </li>
        );
      })}
      {rest > 0 ? (
        <li className="shrink-0">
          <Link
            href={membersHref}
            className="flex items-center justify-center rounded-full bg-neutral-3 text-2 text-neutral-12"
            style={{ width: PORTRAIT_PX, height: PORTRAIT_PX }}
          >
            +{rest}
          </Link>
        </li>
      ) : null}
    </ul>
  );

  return (
    <section
      aria-label={showTitle ? undefined : title}
      aria-labelledby={showTitle ? 'space-overview-people-title' : undefined}
      className={cn('min-w-0 max-w-full', showTitle && 'flex flex-col gap-3')}
    >
      {showTitle ? (
        <OverviewSectionHeader
          icon={SPACE_SECTION_NAV_ICONS.members}
          title={title}
          titleId="space-overview-people-title"
        />
      ) : null}
      {faces}
      {notice ? (
        <p className="mt-2 text-1 text-error-11" role="alert">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

function personLabel(person: {
  name?: string | null;
  surname?: string | null;
  nickname?: string | null;
}) {
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname?.trim() || '';
}

const PRIORITY_RANK: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function pickSignal<
  T extends {
    slug?: string | null;
    title?: string | null;
    type: string;
    priority?: string | null;
    createdAt?: string | Date | null;
  },
>(signals: readonly T[], type?: string) {
  return (
    [...signals]
      .filter(
        (signal) =>
          Boolean(signal.slug?.trim()) && (!type || signal.type === type),
      )
      .sort((left, right) => {
        const rank =
          (PRIORITY_RANK[left.priority ?? ''] ?? 2) -
          (PRIORITY_RANK[right.priority ?? ''] ?? 2);
        if (rank !== 0) return rank;
        return (stampOf(right.createdAt) ?? 0) - (stampOf(left.createdAt) ?? 0);
      })[0] ?? null
  );
}

function plainText(value: string) {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/[*_`>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Short preview before the expand chevron; longer than this can open in place. */
const SIGNAL_PREVIEW_CHARS = 140;

function FeaturedSignalCard({
  href,
  selected,
  type,
  title,
  body,
  expandLabel,
  collapseLabel,
}: {
  href: string;
  selected: boolean;
  type: string;
  title: string;
  body: string;
  expandLabel: string;
  collapseLabel: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const canExpand = body.length > SIGNAL_PREVIEW_CHARS;

  return (
    <div
      className={cn(
        'flex flex-col items-start gap-2 p-4',
        selected && 'relative z-10 bg-foreground/[0.03]',
      )}
    >
      <Link
        href={href}
        aria-current={selected ? 'true' : undefined}
        className="flex w-full min-w-0 flex-col items-start gap-2 hover:opacity-90"
      >
        <SignalCategoryTag type={type} withLabel />
        <span className="text-2 text-foreground">{title}</span>
      </Link>
      {body ? (
        <div className="flex w-full min-w-0 flex-col items-stretch gap-1">
          <p
            className={cn(
              'text-1 text-neutral-11',
              // Only clamp when there is more to reveal — short bodies should
              // not look like empty two-line slots.
              canExpand && !expanded && 'line-clamp-2',
            )}
          >
            {body}
          </p>
          {canExpand ? (
            <button
              type="button"
              className="inline-flex size-6 shrink-0 items-center justify-center self-center text-neutral-11 transition-colors hover:text-foreground"
              aria-expanded={expanded}
              aria-label={expanded ? collapseLabel : expandLabel}
              onClick={() => setExpanded((open) => !open)}
            >
              <ChevronDown
                className={cn(
                  'size-3.5 transition-transform',
                  expanded && 'rotate-180',
                )}
                strokeWidth={1.5}
                aria-hidden
              />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Panel({
  title,
  href,
  openLabel,
  children,
  className,
  icon: Icon,
}: {
  title: string;
  href: string;
  openLabel: string;
  children: ReactNode;
  className?: string;
  icon: (typeof SPACE_SECTION_NAV_ICONS)[keyof typeof SPACE_SECTION_NAV_ICONS];
  /** Kept so existing call sites still compile. Sections stay open. */
  bare?: boolean;
}) {
  return (
    <section className={`flex min-w-0 flex-col gap-4 ${className ?? ''}`}>
      <OverviewSectionHeader
        icon={Icon}
        title={title}
        actions={
          <Link
            href={href}
            className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
          >
            {openLabel}
          </Link>
        }
      />
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-2 text-neutral-11">{children}</p>;
}

type TreasuryAsset = SpaceTreasuryAsset;

function RowsSkeleton() {
  return (
    <div className="grid gap-3">
      <div className="h-4 w-2/3 bg-muted" />
      <div className="h-4 w-1/2 bg-muted" />
      <div className="h-4 w-3/5 bg-muted" />
    </div>
  );
}

/** Mount children once they are near the viewport, so a phone opening skips them. */
function WhenInView({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || shown) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shown]);
  return <div ref={ref}>{shown ? children : null}</div>;
}

export function SpaceDashboard({
  spaceSlug,
  showBanner = true,
  mobileLayout = false,
  initialScreenLayout,
}: {
  spaceSlug: string;
  /**
   * The space's saved layout as the page's server render read it. Used until
   * the space request answers, so the screen opens on the saved sections
   * instead of the default ones.
   */
  initialScreenLayout?: SpaceScreenLayoutInput | null;
  /** When false, sticky columns clear only the menu — no secondary chrome. */
  showBanner?: boolean;
  /** Below `xl` (mobile menu) — honour overview `hiddenMobile`. */
  mobileLayout?: boolean;
}) {
  const locale = useLocale();
  const format = useFormatter();
  const t = useTranslations('OverviewOps');
  const tNav = useTranslations('SelectNavigationAction');
  const tCoherence = useTranslations('CoherenceTab');
  const { person } = useMe();
  const { getAccessToken } = useAuthentication();
  const { space } = useSpaceBySlug(spaceSlug);
  const screenLayout =
    space?.screenLayout !== undefined
      ? space.screenLayout
      : initialScreenLayout;
  const noun = useSpaceNoun({ screenLayout });
  // Phone sections until the real width is known. The server and the first
  // client render agree, so a phone does not start the desktop catalog,
  // agreement dump, or treasury read before paint.
  const [phone, setPhone] = useState(true);
  useLayoutEffect(() => {
    const mq = window.matchMedia('(max-width: 1279px)');
    const apply = () => setPhone(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);
  const overviewVisibility =
    phone || mobileLayout ? { mobile: true } : undefined;
  // The rail is a right column from `lg`. Below that it stacks under the
  // main column, and those sections should keep the main-panel look.
  const [railColumn, setRailColumn] = useState(false);
  useLayoutEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const apply = () => setRailColumn(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);
  // The Space assistant mounts the main app's AI panel; a white-label tree
  // has none of its shell, so the section is left out there.
  const aiAskEnabled = useAiAskEnabled();
  const mainSections = visibleOverviewMainSections(
    screenLayout,
    overviewVisibility,
  ).filter((section) => aiAskEnabled || section !== 'ask');
  const railSections = visibleOverviewRailSections(
    screenLayout,
    overviewVisibility,
  ).filter((section) => aiAskEnabled || section !== 'ask');
  const visibleLayoutSections = visibleOverviewSections(
    screenLayout,
    overviewVisibility,
  ).filter((section) => aiAskEnabled || section !== 'ask');
  const showPeopleTitle = shouldShowOverviewPeopleTitle(visibleLayoutSections);
  const overviewTitle = (key: SpaceOverviewSectionKey) => {
    const labels = screenLayout?.overview?.labels;
    if (!labels?.[key]) return undefined;
    const text = resolveSpaceOverviewLabel(labels, key, locale, '').trim();
    return text || undefined;
  };
  const openingLoads = overviewOpeningLoads([...mainSections, ...railSections]);
  const peopleVisible =
    mainSections.includes('people') || railSections.includes('people');
  const ecosystemVisible =
    mainSections.includes('ecosystem') || railSections.includes('ecosystem');
  const rosterVisible = peopleVisible || ecosystemVisible;
  const catalogSlug = openingLoads.catalog ? spaceSlug : undefined;
  // The strip paints from one page. The full catalog still feeds the greeting
  // counts and the quarter maps, and replaces the strip once it arrives so a
  // higher-priority signal on a later page is not dropped.
  const { coherences, isLoading: catalogLoading } = useFindCoherences({
    spaceSlug: catalogSlug,
  });
  const { coherences: signalPage, isLoading: signalPageLoading } =
    useFindCoherences({
      spaceSlug: catalogSlug,
      pageSize: OPENING_SIGNAL_PAGE,
    });
  const {
    persons,
    spaces: memberSpaces,
    isLoading: membersLoading,
  } = useMembers({
    spaceSlug: rosterVisible ? spaceSlug : undefined,
    page: 1,
    pageSize: OPENING_MEMBER_PAGE,
  });
  useBootHold('space-people', peopleVisible && membersLoading, OPENING_HOLD_MS);
  // Faces are one page. Membership for the greeting is an exact slug on the
  // members route, which a signed-in white-label host already allows. The
  // person's spaces list is refused there, so it cannot decide the greeting.
  const faceList = persons.data ?? [];
  const listedViewer =
    person?.id != null && faceList.some((member) => member.id === person.id);
  const rosterSettled = !rosterVisible || !membersLoading;
  const probeViewer =
    openingLoads.documents &&
    Boolean(person?.slug) &&
    rosterSettled &&
    !listedViewer;
  const viewerSlug = person?.slug;
  const { data: viewerOnRoster } = useSWR(
    probeViewer && viewerSlug
      ? `/api/v1/spaces/${spaceSlug}/members?page=1&pageSize=1&personSlug=${encodeURIComponent(
          viewerSlug,
        )}`
      : null,
    async (endpoint) => {
      const token = await getAccessToken();
      const headers: HeadersInit = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(endpoint, { headers });
      if (!response.ok) {
        throw new Error(`Membership lookup failed (${response.status})`);
      }
      const body = (await response.json()) as {
        persons?: { data?: { slug?: string | null }[] };
      };
      const slug = viewerSlug?.toLowerCase();
      return (body.persons?.data ?? []).some(
        (member) => (member.slug ?? '').toLowerCase() === slug,
      );
    },
  );
  const viewerBelongs = listedViewer || viewerOnRoster === true;
  const { documents, isLoading: updatesLoading } =
    useSpaceDocumentsWithStatuses({
      spaceSlug,
      spaceId: space?.web3SpaceId,
      enabled: openingLoads.documents,
    });
  const [visit, setVisit] = useState<{
    previous: Date | null;
    turn: number;
  } | null>(null);

  useEffect(() => {
    if (!person?.slug) {
      setVisit({ previous: null, turn: 0 });
      return;
    }
    const id = `${person.slug}:${spaceSlug}`;
    const cached = visitSnapshots.get(id);
    if (visitGuard === id && cached) {
      setVisit(cached);
      const release = window.setTimeout(() => {
        visitSnapshots.delete(id);
        if (visitGuard === id) visitGuard = null;
      }, 400);
      return () => window.clearTimeout(release);
    }
    const key = visitStorageKey(person.slug, spaceSlug);
    const previous = readStoredVisit(key);
    const turn = readTurn(turnStorageKey(person.slug, spaceSlug)) + 1;
    const next = { previous, turn };
    visitSnapshots.set(id, next);
    visitGuard = id;
    setVisit(next);
    writeStoredVisit(key, new Date());
    writeTurn(turnStorageKey(person.slug, spaceSlug), turn);
    const release = window.setTimeout(() => {
      visitSnapshots.delete(id);
      if (visitGuard === id) visitGuard = null;
    }, 400);
    return () => window.clearTimeout(release);
  }, [person?.slug, spaceSlug]);

  const { data: treasury, isLoading: treasuryLoading } = useSWR(
    spaceSlug && openingLoads.treasury
      ? [`/api/v1/spaces/${spaceSlug}/assets?bestEffort=true`]
      : null,
    async ([endpoint]) => {
      const empty = { assets: [] as TreasuryAsset[], balance: 0 };
      const token = await getAccessToken();
      const headers: HeadersInit = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(endpoint, { headers });
      if (!response.ok) return empty;
      const body = (await response.json()) as {
        assets?: {
          symbol?: string;
          value?: number;
          usdEqual?: number;
          address?: string;
        }[];
        balance?: number;
      };
      // Keep zero-balance cards (e.g. newly issued HUMAILLL) so Treasury +
      // holder graphs still mount once the space has at least one token.
      const assets = mapSpaceTreasuryAssets(body.assets);
      const balance =
        typeof body.balance === 'number' && Number.isFinite(body.balance)
          ? body.balance
          : assets.reduce((sum, asset) => sum + asset.usdEqual, 0);
      return { assets, balance };
    },
    { revalidateOnFocus: false },
  );

  const openSignals = useMemo(
    () => (coherences ?? []).filter((signal) => !signal.archived),
    [coherences],
  );
  const stripSignals = useMemo(() => {
    // A failed catalog leaves `coherences` undefined. Keep the page that
    // already painted. An empty array is a successful catalog and wins.
    const catalogReady = !catalogLoading && coherences != null;
    const source = catalogReady ? coherences : signalPage ?? [];
    return source.filter((signal) => !signal.archived);
  }, [catalogLoading, coherences, signalPage]);

  const recentActivity = useMemo(() => {
    const rows = [
      ...documents.accepted.map((item) => ({
        ...item,
        activityStatus: 'accepted' as const,
      })),
      ...documents.rejected.map((item) => ({
        ...item,
        activityStatus: 'rejected' as const,
      })),
      ...documents.onVoting.map((item) => ({
        ...item,
        activityStatus: 'onVoting' as const,
      })),
    ];
    return rows
      .sort(
        (left, right) =>
          (stampOf(right.createdAt) ?? 0) - (stampOf(left.createdAt) ?? 0),
      )
      .slice(0, 3);
  }, [documents.accepted, documents.onVoting, documents.rejected]);

  const weekSignals = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return openSignals
      .filter((signal) => (stampOf(signal.createdAt) ?? 0) >= cutoff)
      .sort(
        (left, right) =>
          (stampOf(right.createdAt) ?? 0) - (stampOf(left.createdAt) ?? 0),
      );
  }, [openSignals]);

  const people = faceList;
  const memberTotal = persons.pagination?.total ?? people.length;
  const spaces = memberSpaces.data ?? [];
  const memberSpaceTotal = memberSpaces.pagination?.total ?? spaces.length;
  const assets = treasury?.assets ?? [];
  const treasuryBalance = treasury?.balance ?? 0;
  const home = `/${locale}/dho/${spaceSlug}`;
  const turn = visit?.turn ?? 0;
  const name = person?.name?.trim() || person?.nickname?.trim() || '';
  const longAway =
    visit?.previous != null &&
    Date.now() - visit.previous.getTime() >= LONG_ABSENCE_MS;
  const riskCount = openSignals.filter(
    (signal) => signal.type === 'Risk',
  ).length;
  const tensionCount = openSignals.filter(
    (signal) => signal.type === 'Tension',
  ).length;
  const situation: Situation = longAway
    ? 'back'
    : viewerBelongs && documents.onVoting.length > 0
    ? 'vote'
    : riskCount > 0 && riskCount >= tensionCount
    ? 'risk'
    : tensionCount > 0
    ? 'tension'
    : weekSignals.length > 0
    ? 'fresh'
    : 'quiet';
  const sinceSignals =
    visit?.previous == null
      ? weekSignals
      : openSignals.filter(
          (signal) =>
            (stampOf(signal.createdAt) ?? 0) > visit.previous!.getTime(),
        );
  const sinceParts = [
    sinceSignals.length > 0
      ? t('briefSignals', { count: sinceSignals.length })
      : null,
    documents.onVoting.length > 0
      ? t('briefVotes', { count: documents.onVoting.length })
      : null,
  ].filter(Boolean);
  const sinceLine =
    visit?.previous == null
      ? t('briefFirst', { space: space?.title ?? spaceSlug })
      : sinceParts.length === 0
      ? t('briefQuiet')
      : t('briefSince', {
          date: format.dateTime(visit.previous, { dateStyle: 'medium' }),
          update: sinceParts.join(' · '),
        });
  const typeCounts = new Map<string, number>();
  for (const signal of openSignals) {
    typeCounts.set(signal.type, (typeCounts.get(signal.type) ?? 0) + 1);
  }
  let dominantType: string | null = null;
  let dominantCount = 0;
  for (const [type, count] of typeCounts) {
    if (count > dominantCount) {
      dominantType = type;
      dominantCount = count;
    }
  }
  const diagnosis =
    dominantType && dominantCount >= 2
      ? t('briefDiagnosis', {
          type: tCoherence.has(`types.${dominantType}` as 'types.Need')
            ? tCoherence(`types.${dominantType}` as 'types.Need')
            : dominantType,
        })
      : null;
  const linkedWeek = weekSignals.filter(
    (signal): signal is typeof signal & { slug: string } =>
      Boolean(signal.slug),
  );
  const nextSignal = linkedWeek[turn % Math.max(linkedWeek.length, 1)];
  /**
   * The greeting arrow opens one record, never a type filter.
   * A signal link is the signal's own page.
   */
  const greetingLink = (() => {
    if (situation === 'vote') {
      const proposal = documents.onVoting.find((item) => item.slug?.trim());
      if (!proposal?.slug) return null;
      return {
        href: `${home}/agreements/proposal/${proposal.slug}`,
        title: proposal.title?.trim() || t('untitledProposal'),
        signalSlug: null as string | null,
      };
    }
    const signal =
      situation === 'risk'
        ? pickSignal(openSignals, 'Risk')
        : situation === 'tension'
        ? pickSignal(openSignals, 'Tension')
        : situation === 'fresh' || situation === 'back'
        ? pickSignal(weekSignals)
        : null;
    if (!signal?.slug) return null;
    return {
      href: `${home}/coherence/signal/${encodeURIComponent(signal.slug)}`,
      title: signal.title?.trim() || signal.slug,
      signalSlug: signal.slug,
    };
  })();
  const featuredSignals = [...stripSignals]
    .filter((signal): signal is typeof signal & { slug: string } =>
      Boolean(signal.slug),
    )
    .sort((left, right) => {
      const rank =
        (PRIORITY_RANK[left.priority] ?? 2) -
        (PRIORITY_RANK[right.priority] ?? 2);
      if (rank !== 0) return rank;
      return (stampOf(right.createdAt) ?? 0) - (stampOf(left.createdAt) ?? 0);
    })
    .slice(0, 4);
  const showTreasury = treasuryLoading || assets.length > 0;
  const showEcosystem = memberSpaceTotal > 0 || space?.parentId != null;
  const stripLoading =
    signalPageLoading || (catalogLoading && featuredSignals.length === 0);
  const showSignals = stripLoading || featuredSignals.length > 0;

  const greetingKey = GREETING[situation][turn % 2] ?? 'greetingQuietA';
  const greetingLine = (() => {
    if (noun.kind !== 'space') {
      if (greetingKey === 'greetingFreshB') {
        return fillSpaceNounTemplate(noun.greetingFreshB, { name });
      }
      if (greetingKey === 'greetingTensionA') {
        return fillSpaceNounTemplate(noun.greetingTensionA, { name });
      }
      if (greetingKey === 'greetingQuietB') {
        return fillSpaceNounTemplate(noun.greetingQuietB, { name });
      }
    }
    return t(greetingKey, { name });
  })();
  const greeting = name ? (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="w-full min-w-0 text-3 font-medium leading-snug text-foreground [font-family:var(--font-family-heading)]">
          {greetingLine}
        </p>
        {greetingLink ? (
          <Link
            href={greetingLink.href}
            className="group inline-flex w-full min-w-0 max-w-full items-center gap-1.5 text-1 text-neutral-11 hover:text-[color:var(--space-spot,var(--space-accent))]"
          >
            <span className="min-w-0 flex-1 truncate">
              {greetingLink.title}
            </span>
            <ArrowUpRight
              className="size-3.5 shrink-0 opacity-70 transition-opacity group-hover:opacity-100"
              strokeWidth={1.5}
              aria-hidden
            />
          </Link>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 border-t border-border pt-3">
        <p className="w-full min-w-0 text-2 text-neutral-11">{sinceLine}</p>
        {diagnosis ? (
          <p className="w-full min-w-0 text-2 font-medium text-[color:var(--space-spot,var(--space-accent))]">
            {diagnosis}
          </p>
        ) : null}
      </div>
      {nextSignal?.slug &&
      greetingLink?.href !==
        `${home}/coherence/signal/${encodeURIComponent(nextSignal.slug)}` ? (
        <div className="border-t border-border pt-3">
          <Link
            href={`${home}/coherence/signal/${encodeURIComponent(
              nextSignal.slug,
            )}`}
            className="inline-flex w-full min-w-0 items-baseline gap-1.5 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
          >
            {t('briefNext', { title: nextSignal.title })}
          </Link>
        </div>
      ) : null}
    </div>
  ) : null;

  const renderSection = (
    section: SpaceOverviewSectionKey,
    placement: 'main' | 'rail' = 'main',
  ): ReactNode => {
    if (section === 'people') {
      const peopleTitle =
        overviewTitle('people') ??
        (noun.kind === 'space' ? t('peopleHere') : noun.peopleHere);
      if (!membersLoading && people.length === 0) return null;
      return (
        <SpaceMemberCircles
          key="people"
          people={membersLoading ? [] : people}
          membersHref={`${home}/members`}
          title={peopleTitle}
          total={memberTotal}
          loading={membersLoading}
          showTitle={showPeopleTitle}
        />
      );
    }
    if (section === 'around') {
      return (
        <SpaceOverviewLead
          key="around"
          spaceSlug={spaceSlug}
          part="around"
          title={overviewTitle('around')}
          initialScreenLayout={initialScreenLayout}
          variant={placement === 'rail' ? 'rail' : 'strip'}
        />
      );
    }
    if (section === 'ask') {
      return (
        <SpaceOverviewLead
          key="ask"
          spaceSlug={spaceSlug}
          part="ask"
          title={overviewTitle('ask')}
          initialScreenLayout={initialScreenLayout}
          variant={placement === 'rail' ? 'rail' : 'strip'}
        />
      );
    }
    if (section === 'needs') {
      return (
        <SpaceAttention
          key="needs"
          lang={locale as Locale}
          spaceSlug={spaceSlug}
          turn={turn}
          intro={greeting}
          title={overviewTitle('needs')}
        />
      );
    }
    if (section === 'signals' && showSignals) {
      return (
        <section key="signals" className="min-w-0">
          <OverviewSectionHeader
            icon={SPACE_SECTION_NAV_ICONS.coherence}
            title={overviewTitle('signals') ?? t('signalsTitle')}
            actions={
              <Link
                href={`${home}/coherence`}
                className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
              >
                {t('open')}
              </Link>
            }
          />
          <div className="mt-3 min-w-0 border border-border !bg-transparent">
            {stripLoading && featuredSignals.length === 0 ? (
              <div className="flex flex-col divide-y divide-border">
                <div className="p-4">
                  <RowsSkeleton />
                </div>
                <div className="p-4">
                  <RowsSkeleton />
                </div>
              </div>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {featuredSignals.map((signal) => {
                  const body = plainText(signal.description ?? '');
                  const selected = greetingLink?.signalSlug === signal.slug;
                  return (
                    <li key={signal.slug}>
                      <FeaturedSignalCard
                        href={getSignalPath(
                          locale as Locale,
                          spaceSlug,
                          signal.slug,
                        )}
                        selected={selected}
                        type={signal.type}
                        title={signal.title}
                        body={body}
                        expandLabel={t('signalExpand')}
                        collapseLabel={t('signalCollapse')}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      );
    }
    if (section === 'quarter' && openSignals.length > 0) {
      return (
        <SignalHeatMaps
          key="quarter"
          title={overviewTitle('quarter') ?? t('insightsTitle')}
          href={`${home}/coherence`}
          openLabel={t('open')}
          signals={openSignals}
          isLoading={catalogLoading}
          empty={t('signalsEmpty')}
          hrefForType={(type) =>
            `${home}/coherence?type=${encodeURIComponent(type)}`
          }
        />
      );
    }
    if (section === 'activity') {
      return (
        <section key="activity" className="min-w-0">
          <OverviewSectionHeader
            icon={SPACE_SECTION_NAV_ICONS.agreements}
            title={overviewTitle('activity') ?? t('lastActivityTitle')}
            actions={
              <Link
                href={`${home}/agreements`}
                className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
              >
                {t('open')}
              </Link>
            }
          />
          <div className="mt-3">
            {updatesLoading ? (
              <RowsSkeleton />
            ) : recentActivity.length === 0 ? (
              <Quiet>{t('noRecentActivity')}</Quiet>
            ) : (
              <SpaceActivityList
                items={recentActivity}
                untitled={t('untitledProposal')}
                hrefFor={(slug) =>
                  slug
                    ? `${home}/agreements/proposal/${slug}`
                    : `${home}/agreements`
                }
                statusLabel={(status) =>
                  status === 'accepted'
                    ? t('statusAccepted')
                    : status === 'rejected'
                    ? t('statusRejected')
                    : t('statusOnVoting')
                }
              />
            )}
          </div>
        </section>
      );
    }
    if (section === 'governance') {
      return (
        <Panel
          key="governance"
          bare
          icon={SPACE_SECTION_NAV_ICONS.agreements}
          title={overviewTitle('governance') ?? t('governanceTitle')}
          href={`${home}/agreements`}
          openLabel={t('open')}
        >
          <SpaceGovernanceCharts spaceSlug={spaceSlug} stacked />
        </Panel>
      );
    }
    if (section === 'ecosystem' && showEcosystem) {
      return (
        <Panel
          key="ecosystem"
          icon={SPACE_SECTION_NAV_ICONS['ecosystem-navigation']}
          title={overviewTitle('ecosystem') ?? tNav('ecosystem')}
          href={`${home}/ecosystem-navigation`}
          openLabel={t('open')}
        >
          <EcosystemDiagram
            spaceSlug={spaceSlug}
            stacked
            showMembership={placement !== 'rail'}
          />
        </Panel>
      );
    }
    if (section === 'treasury' && showTreasury) {
      return (
        <OverviewTreasuryStrip
          key={placement === 'rail' ? 'treasury-rail' : 'treasury'}
          title={overviewTitle('treasury') ?? t('treasuryTitle')}
          href={`${home}/treasury`}
          openLabel={t('open')}
          balance={treasuryBalance}
          assets={assets}
          isLoading={treasuryLoading}
          web3SpaceId={space?.web3SpaceId}
          rewardsHref={
            space?.web3SpaceId != null ? `${home}/treasury?tab=rewards` : null
          }
          variant={placement === 'rail' ? 'summary' : 'strip'}
        />
      );
    }
    if (section === 'mission') {
      return (
        <OverviewMissionWidget
          key={placement === 'rail' ? 'mission-rail' : 'mission'}
          spaceSlug={spaceSlug}
          home={home}
          title={overviewTitle('mission')}
          placement={placement}
        />
      );
    }
    if (section === 'stats') {
      return (
        <OverviewStatsWidget
          key={placement === 'rail' ? 'stats-rail' : 'stats'}
          spaceSlug={spaceSlug}
          home={home}
          placement={placement}
        />
      );
    }
    if (section === 'upcoming-calls') {
      return (
        <OverviewUpcomingCallsWidget
          key={placement === 'rail' ? 'upcoming-calls-rail' : 'upcoming-calls'}
          spaceSlug={spaceSlug}
          home={home}
          title={overviewTitle('upcoming-calls')}
        />
      );
    }
    if (section === 'core-contributors') {
      return (
        <OverviewCoreContributorsWidget
          key={
            placement === 'rail'
              ? 'core-contributors-rail'
              : 'core-contributors'
          }
          spaceSlug={spaceSlug}
          home={home}
          lang={locale}
          title={overviewTitle('core-contributors')}
          placement={placement}
        />
      );
    }
    if (section === 'quests') {
      return (
        <OverviewQuestsWidget
          key={placement === 'rail' ? 'quests-rail' : 'quests'}
          spaceSlug={spaceSlug}
          home={home}
          title={overviewTitle('quests')}
          placement={placement}
        />
      );
    }
    if (section === 'top-signals') {
      return (
        <OverviewTopSignalsWidget
          key={placement === 'rail' ? 'top-signals-rail' : 'top-signals'}
          spaceSlug={spaceSlug}
          home={home}
          title={overviewTitle('top-signals')}
          locale={locale}
          placement={placement}
        />
      );
    }
    if (section === 'liquid-treasury') {
      return (
        <OverviewLiquidTreasuryWidget
          key={
            placement === 'rail' ? 'liquid-treasury-rail' : 'liquid-treasury'
          }
          spaceSlug={spaceSlug}
          home={home}
          title={overviewTitle('liquid-treasury')}
          placement={placement}
        />
      );
    }
    if (section === 'token-holdings') {
      const holdingsTitle =
        overviewTitle('token-holdings') ?? t('tokenHoldingsTitle');
      return (
        <SpaceTokenHolderDiagrams
          key="token-holdings"
          spaceSlug={spaceSlug}
          // Main web: two columns. Rail stays single-column (narrow).
          stacked={placement === 'rail'}
          showExport={false}
          sectionHeader={
            <OverviewSectionHeader
              icon={SPACE_SECTION_NAV_ICONS.wallet}
              title={holdingsTitle}
              titleId="space-overview-token-holdings-title"
              actions={
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                  <ExportTokenHoldersButton
                    spaceSlug={spaceSlug}
                    getAccessToken={getAccessToken}
                  />
                  <Link
                    href={`${home}/treasury`}
                    className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
                  >
                    {t('open')}
                  </Link>
                </div>
              }
            />
          }
        />
      );
    }
    return null;
  };

  const { open: aiPanelOpen } = useAiPanel();
  // When AI is open, drop the overview rail (Needs you, etc.) so the center
  // column can breathe — same idea as mutually exclusive side panels.
  const showRail = railSections.length > 0 && !aiPanelOpen;
  // One scroll the whole way, with or without the cover. The columns stay
  // sticky scrollports: the wheel moves the page until they lock, then the
  // column, and past either edge the page again (footer, or the cover).
  // Swapping overflow at the lock line was the hitch.
  const chainMainScroll = useChainScrollAtEdge({ handoffAtSticky: true });
  const chainRailScroll = useChainScrollAtEdge({ handoffAtSticky: true });

  useEffect(() => {
    if (!showBanner) {
      document.documentElement.style.removeProperty('--overview-fold-top');
      return;
    }
    // Measured once and on resize. Writing this on every scroll frame changed
    // the column height under the wheel.
    const publish = () => {
      const bar = document.querySelector<HTMLElement>(
        '[data-space-sticky-bar]',
      );
      const menuTop = readMenuTopPx();
      const barBottom = bar?.getBoundingClientRect().bottom ?? 0;
      const appearAt =
        Number.isFinite(barBottom) && barBottom > menuTop ? barBottom : menuTop;
      const next = `${Math.ceil(appearAt)}px`;
      const root = document.documentElement;
      if (root.style.getPropertyValue('--overview-fold-top') !== next) {
        root.style.setProperty('--overview-fold-top', next);
      }
    };
    publish();
    const bar = document.querySelector<HTMLElement>('[data-space-sticky-bar]');
    const ro =
      typeof ResizeObserver !== 'undefined' && bar
        ? new ResizeObserver(publish)
        : null;
    if (bar) ro?.observe(bar);
    window.addEventListener('resize', publish);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', publish);
      document.documentElement.style.removeProperty('--overview-fold-top');
    };
  }, [showBanner]);

  // Messages-style at lg+: both columns share one fold height so bottoms stay
  // aligned. Rail stays on the right — never reflow under main when AI/chat
  // opens. Secondary chrome only mounts when the banner is on. Mobile already
  // page-scrolls because these lg: rules do not apply.
  const columnFoldHeight = showBanner
    ? 'lg:h-[calc(100svh-var(--overview-fold-top,calc(var(--menu-top-height,4.5rem)+var(--secondary-chrome-actions-row-height,66px)))-2rem)] lg:max-h-[calc(100svh-var(--overview-fold-top,calc(var(--menu-top-height,4.5rem)+var(--secondary-chrome-actions-row-height,66px)))-2rem)]'
    : 'lg:h-[calc(100svh-var(--menu-top-height,4.5rem)-0.75rem-2rem)] lg:max-h-[calc(100svh-var(--menu-top-height,4.5rem)-0.75rem-2rem)]';
  const columnStickyClass = showBanner
    ? 'lg:sticky lg:top-[var(--overview-fold-top,calc(var(--menu-top-height,4.5rem)+var(--secondary-chrome-actions-row-height,66px)))] lg:z-10'
    : 'lg:sticky lg:top-[calc(var(--menu-top-height,4.5rem)+0.75rem)] lg:z-10';
  const columnScrollClass = cn(
    columnStickyClass,
    // Clear on purpose. Tile shells carry the paper; the column must not,
    // or that fill covers the padding and the gaps between tiles.
    'lg:bg-transparent',
    columnFoldHeight,
    'lg:min-h-0 lg:[scrollbar-gutter:stable]',
    'lg:overflow-y-auto lg:overscroll-contain narrow-scrollbar',
    // Shared inset before each thumb, so See more and the rail controls
    // sit the same distance from the scrollbar. The column stays clear,
    // so this is wash, not a paper strip.
    'lg:pr-2',
    OVERVIEW_COLUMN_CHILD_LAYOUT,
  );
  const railScrollClass = cn(
    columnStickyClass,
    'lg:bg-transparent',
    columnFoldHeight,
    'lg:min-h-0 lg:[scrollbar-gutter:stable]',
    'lg:overflow-y-auto lg:overscroll-contain narrow-scrollbar',
    // Matches the main column inset before the thumb.
    'lg:pr-2',
    OVERVIEW_COLUMN_CHILD_LAYOUT,
  );

  return (
    <div
      className={cn(
        'space-dashboard-surface flex flex-col gap-12',
        // Horizontal column gap stays `--spacing-6` (32px). Vertical section
        // gaps live on each column so mobile and desktop stay consistent.
        showRail && 'lg:flex-row lg:items-start lg:gap-6',
      )}
    >
      <div
        ref={showRail ? chainMainScroll : undefined}
        data-overview-column={showRail ? '' : undefined}
        className={cn(
          `flex min-w-0 flex-1 flex-col ${OVERVIEW_MAIN_SECTION_GAP_CLASS}`,
          // The column gap is the space between the panels. The thumb inset
          // lives on the scroll class, shared with the rail.
          showRail && columnScrollClass,
        )}
      >
        {mainSections.map((section) => renderSection(section, 'main'))}
        {phone ? (
          <WhenInView>
            <HomeTokenHoldingsDashboardLazy spaceSlug={spaceSlug} />
          </WhenInView>
        ) : (
          <HomeTokenHoldingsDashboardLazy spaceSlug={spaceSlug} />
        )}
      </div>
      {showRail ? (
        <aside
          ref={chainRailScroll}
          data-overview-column=""
          data-overview-rail=""
          aria-label={t('overviewRailLabel')}
          className={cn(
            `flex w-full min-w-0 flex-col ${OVERVIEW_RAIL_SECTION_GAP_CLASS} lg:[&_.craft-page-title]:text-5`,
            'lg:w-[min(22rem,36%)] lg:shrink-0',
            railScrollClass,
          )}
        >
          {railSections.map((section) => {
            const node = renderSection(section, railColumn ? 'rail' : 'main');
            if (node == null) return null;
            // Around, Ask, and token holdings already carry their own chrome.
            // Signals and treasury share the same filled tile as Needs you.
            // The fill is the desktop right column only.
            const bareStrip =
              section === 'around' ||
              section === 'ask' ||
              section === 'token-holdings' ||
              section === 'mission' ||
              section === 'stats' ||
              section === 'upcoming-calls' ||
              section === 'quests' ||
              section === 'core-contributors' ||
              section === 'top-signals' ||
              section === 'liquid-treasury';
            return (
              <div
                key={`rail-${section}`}
                className={
                  bareStrip || !railColumn
                    ? 'flex min-w-0 shrink-0 flex-col'
                    : 'flex min-w-0 shrink-0 flex-col border border-border bg-background p-4'
                }
              >
                {node}
              </div>
            );
          })}
        </aside>
      ) : null}
    </div>
  );
}
