'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { ArrowUpRight } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  isCatalogueToken,
  isHyphaToken,
  useFindCoherences,
  useMe,
  useSpaceBySlug,
} from '@hypha-platform/core/client';
import {
  resolveSpaceOverviewLabel,
  visibleOverviewSections,
  type SpaceOverviewSectionKey,
} from '@hypha-platform/core/space/screen-layout';
import {
  PersonAvatar,
  sortByMostRecentlyActive,
  useMemberDirectoryConnect,
  useMemberPresence,
  SignalCategoryTag,
  SpaceAttention,
  SpaceOverviewLead,
  SpacePendingRewardsSection,
  fillSpaceNounTemplate,
  useDisplayCurrency,
  useSpaceDocumentsWithStatuses,
  useSpaceNoun,
} from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import { Tooltip, TooltipContent, TooltipTrigger } from '@hypha-platform/ui';
import { EcosystemDiagram } from '@web/components/ecosystem-diagram';
import { useMembers } from '@web/hooks/use-members';

import { OverviewMonth } from './overview-month';
import { SignalHeatMaps } from './signal-heat-map';
import { SpaceActivityList } from './space-activity';
import {
  mapSpaceTreasuryAssets,
  spaceTreasuryDistributionShare,
  topSpaceTreasuryAssets,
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
/** Readable on a phone without dominating the title. They wrap instead of overflowing. */
const PORTRAIT_PX = 40;
/** A week or more away is enough for a warm welcome back. No judgment. */
const LONG_ABSENCE_MS = 7 * 24 * 60 * 60 * 1000;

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
}) {
  const t = useTranslations('OverviewOps');
  const { person: me } = useMe();
  const { openChat, notice } = useMemberDirectoryConnect(people);
  const personIds = useMemo(() => people.map((person) => person.id), [people]);
  const {
    presenceById,
    lastActiveById,
    isLoading: presenceLoading,
  } = useMemberPresence(personIds);

  const ordered = useMemo(() => {
    if (presenceLoading) return people;
    return sortByMostRecentlyActive(people, presenceById, lastActiveById);
  }, [people, presenceById, lastActiveById, presenceLoading]);
  const visible = ordered.slice(0, VISIBLE_MEMBERS);
  const rest = ordered.length - visible.length;

  return (
    <section aria-label={title} className="min-w-0 max-w-full">
      <h2 className={SECTION_TITLE}>{title}</h2>
      {presenceLoading ? (
        <div className="mt-4 flex max-w-full flex-wrap gap-3" aria-hidden>
          {Array.from(
            { length: Math.min(VISIBLE_MEMBERS, people.length) },
            (_, index) => (
              <span
                key={index}
                className="animate-pulse rounded-full bg-neutral-3"
                style={{ width: PORTRAIT_PX, height: PORTRAIT_PX }}
              />
            ),
          )}
        </div>
      ) : (
        <ul className="mt-4 flex max-w-full flex-wrap items-center gap-3">
          {visible.map((person, index) => {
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
                        <span
                          className={
                            index === 0
                              ? 'inline-flex rounded-full ring-1 ring-foreground'
                              : 'inline-flex rounded-full'
                          }
                        >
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
            <li>
              <Link
                href={membersHref}
                className="flex items-center justify-center rounded-full border border-neutral-7 text-2 text-neutral-12"
                style={{ width: PORTRAIT_PX, height: PORTRAIT_PX }}
              >
                +{rest}
              </Link>
            </li>
          ) : null}
        </ul>
      )}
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

/** Alternating light and dark mixes of the space hue so neighboring slices stay distinct. */
const DISTRIBUTION_FILLS = [
  'var(--space-spot, var(--space-accent))',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 22%, white 78%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 58%, black 42%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 50%, white 50%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 40%, black 60%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 68%, white 32%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 76%, black 24%)',
  'color-mix(in oklab, var(--space-spot, var(--space-accent)) 34%, white 66%)',
];

const SECTION_TITLE = 'craft-page-title min-w-0 text-6 font-medium';

function pieWedge(start: number, end: number) {
  const radius = 1;
  const large = end - start > Math.PI ? 1 : 0;
  const x1 = Math.cos(start) * radius;
  const y1 = Math.sin(start) * radius;
  const x2 = Math.cos(end) * radius;
  const y2 = Math.sin(end) * radius;
  return `M 0 0 L ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z`;
}

function Panel({
  title,
  href,
  openLabel,
  children,
  className,
}: {
  title: string;
  href: string;
  openLabel: string;
  children: ReactNode;
  className?: string;
  /** Kept so existing call sites still compile. Sections stay open. */
  bare?: boolean;
}) {
  return (
    <section className={`flex min-w-0 flex-col gap-4 ${className ?? ''}`}>
      <div className="flex w-full flex-wrap items-end justify-between gap-3">
        <h2 className={SECTION_TITLE}>{title}</h2>
        <Link
          href={href}
          className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
        >
          {openLabel}
        </Link>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-2 text-neutral-11">{children}</p>;
}

type TreasuryAsset = SpaceTreasuryAsset;

/** USDC, EURC, and the other catalogue assets that are not HYPHA. */
function isLiquidNonHypha(asset: TreasuryAsset) {
  return isCatalogueToken(asset.address) && !isHyphaToken(asset.address);
}

function RowsSkeleton() {
  return (
    <div className="grid gap-3">
      <div className="h-4 w-2/3 bg-muted" />
      <div className="h-4 w-1/2 bg-muted" />
      <div className="h-4 w-3/5 bg-muted" />
    </div>
  );
}

export function SpaceDashboard({ spaceSlug }: { spaceSlug: string }) {
  const locale = useLocale();
  const format = useFormatter();
  const t = useTranslations('OverviewOps');
  const tTreasury = useTranslations('TreasuryTab');
  const tCommon = useTranslations('Common');
  const tNav = useTranslations('SelectNavigationAction');
  const tCoherence = useTranslations('CoherenceTab');
  const { formatFromUsd } = useDisplayCurrency();
  const { person } = useMe();
  const { getAccessToken } = useAuthentication();
  const { space } = useSpaceBySlug(spaceSlug);
  const noun = useSpaceNoun(space);
  const overviewSections = visibleOverviewSections(space?.screenLayout);
  const overviewTitle = (key: SpaceOverviewSectionKey) => {
    const labels = space?.screenLayout?.overview?.labels;
    if (!labels?.[key]) return undefined;
    const text = resolveSpaceOverviewLabel(labels, key, locale, '').trim();
    return text || undefined;
  };
  const calendarBesideActivity =
    overviewSections.includes('activity') &&
    overviewSections.includes('calendar');
  const { coherences, isLoading: signalsLoading } = useFindCoherences({
    spaceSlug,
  });
  const {
    persons,
    spaces: memberSpaces,
    isLoading: membersLoading,
  } = useMembers({
    spaceSlug,
    paginationDisabled: true,
  });
  const { documents, isLoading: updatesLoading } =
    useSpaceDocumentsWithStatuses({
      spaceSlug,
      spaceId: space?.web3SpaceId,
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
    spaceSlug ? [`/api/v1/spaces/${spaceSlug}/assets?bestEffort=true`] : null,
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

  const people = persons.data ?? [];
  const viewerBelongs =
    !membersLoading &&
    person?.id != null &&
    people.some((member) => member.id === person.id);
  const spaces = memberSpaces.data ?? [];
  const assets = treasury?.assets ?? [];
  const treasuryBalance = treasury?.balance ?? 0;
  const spaceTokens = assets.filter((asset) => !isLiquidNonHypha(asset));
  const liquidTokens = assets.filter(isLiquidNonHypha);
  const distributionTokens = assets;
  const assetTotal = distributionTokens.reduce(
    (sum, asset) => sum + asset.value,
    0,
  );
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
   * A signal link is `?signal=<slug>` so that card is the selected one.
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
      href: `${home}/coherence?signal=${encodeURIComponent(signal.slug)}`,
      title: signal.title?.trim() || signal.slug,
      signalSlug: signal.slug,
    };
  })();
  const featuredSignals = [...openSignals]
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
  const showEcosystem = spaces.length > 0 || space?.parentId != null;
  const showSignals = signalsLoading || featuredSignals.length > 0;
  // Name the five largest holdings. A lone unfunded token still appears.
  const distributionSlices = topSpaceTreasuryAssets(distributionTokens);
  const distributionWedges = (() => {
    let cursor = -Math.PI / 2;
    return distributionSlices.map((asset, index) => {
      const share = spaceTreasuryDistributionShare(
        asset.value,
        assetTotal,
        distributionSlices.length,
      );
      const start = cursor;
      const end = cursor + share * Math.PI * 2;
      cursor = end;
      return {
        key: asset.address || asset.symbol,
        symbol: asset.symbol,
        share,
        start,
        end,
        fill: DISTRIBUTION_FILLS[index % DISTRIBUTION_FILLS.length] ?? '',
        listed: true,
      };
    });
  })();
  const distributionChart = (() => {
    const covered = distributionWedges.reduce(
      (sum, wedge) => sum + wedge.share,
      0,
    );
    const rest = 1 - covered;
    if (rest <= 0.0005 || distributionWedges.length === 0) {
      return distributionWedges;
    }
    const last = distributionWedges[distributionWedges.length - 1];
    if (!last) return distributionWedges;
    return [
      ...distributionWedges,
      {
        key: 'remainder',
        symbol: '',
        share: rest,
        start: last.end,
        end: last.end + rest * Math.PI * 2,
        fill: 'color-mix(in srgb, var(--foreground) 14%, transparent)',
        listed: false,
      },
    ];
  })();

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
    <>
      {greetingLink ? (
        <Link
          href={greetingLink.href}
          className="group inline-flex max-w-full items-baseline gap-2 text-foreground hover:text-[color:var(--space-spot,var(--space-accent))]"
        >
          <span className="text-3 font-medium [font-family:var(--font-family-heading)]">
            {greetingLine}
          </span>
          <span className="inline-flex min-w-0 max-w-[16rem] shrink items-center gap-1 text-1 text-neutral-11 group-hover:text-[color:var(--space-spot,var(--space-accent))]">
            <span className="truncate">{greetingLink.title}</span>
            <ArrowUpRight
              className="size-4 shrink-0"
              strokeWidth={1.5}
              aria-hidden
            />
          </span>
        </Link>
      ) : (
        <p className="text-3 font-medium text-foreground [font-family:var(--font-family-heading)]">
          {greetingLine}
        </p>
      )}
      <p className="text-2 text-neutral-11">{sinceLine}</p>
      {diagnosis ? (
        <p className="text-2 text-[color:var(--space-spot,var(--space-accent))]">
          {diagnosis}
        </p>
      ) : null}
      {nextSignal?.slug &&
      greetingLink?.href !==
        `${home}/coherence?signal=${encodeURIComponent(nextSignal.slug)}` ? (
        <Link
          href={`${home}/coherence?signal=${encodeURIComponent(
            nextSignal.slug,
          )}`}
          className="text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
        >
          {t('briefNext', { title: nextSignal.title })}
        </Link>
      ) : null}
    </>
  ) : null;

  return (
    <div className="space-dashboard-surface flex flex-col gap-12">
      {overviewSections.map((section) => {
        if (section === 'people') {
          const peopleTitle =
            overviewTitle('people') ??
            (noun.kind === 'space' ? t('peopleHere') : noun.peopleHere);
          if (membersLoading) {
            return (
              <section key="people" className="min-w-0 max-w-full" aria-hidden>
                <div className="h-7 w-40 bg-neutral-3" />
                <div className="mt-4 flex max-w-full flex-wrap gap-3">
                  {Array.from({ length: 5 }, (_, index) => (
                    <span
                      key={index}
                      className="animate-pulse rounded-full bg-neutral-3"
                      style={{ width: PORTRAIT_PX, height: PORTRAIT_PX }}
                    />
                  ))}
                </div>
              </section>
            );
          }
          if (people.length === 0) return null;
          return (
            <SpaceMemberCircles
              key="people"
              people={people}
              membersHref={`${home}/members`}
              title={peopleTitle}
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
              <div className="flex w-full flex-wrap items-end justify-between gap-3">
                <h2 className={SECTION_TITLE}>
                  {overviewTitle('signals') ?? t('signalsTitle')}
                </h2>
                <Link
                  href={`${home}/coherence`}
                  className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
                >
                  {t('open')}
                </Link>
              </div>
              {signalsLoading && featuredSignals.length === 0 ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <RowsSkeleton />
                  <RowsSkeleton />
                </div>
              ) : (
                <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                  {featuredSignals.map((signal) => {
                    const body = plainText(signal.description);
                    const selected = greetingLink?.signalSlug === signal.slug;
                    return (
                      <li key={signal.slug}>
                        <Link
                          href={`${home}/coherence?signal=${encodeURIComponent(
                            signal.slug,
                          )}`}
                          aria-current={selected ? 'true' : undefined}
                          className={
                            selected
                              ? 'craft-card-interactive relative z-10 flex h-full flex-col gap-2 border-foreground p-4 outline outline-1 outline-foreground'
                              : 'craft-card-interactive flex h-full flex-col gap-2 p-4'
                          }
                        >
                          <SignalCategoryTag type={signal.type} withLabel />
                          <span className="text-2 text-foreground">
                            {signal.title}
                          </span>
                          {body ? (
                            <span className="line-clamp-4 text-1 text-neutral-11">
                              {body}
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        }
        if (section === 'quarter' && featuredSignals.length > 0) {
          return (
            <Panel
              key="quarter"
              title={overviewTitle('quarter') ?? t('insightsTitle')}
              href={`${home}/coherence`}
              openLabel={t('open')}
            >
              <div className="min-w-0 overflow-x-auto">
                <SignalHeatMaps
                  signals={openSignals}
                  isLoading={signalsLoading}
                  empty={t('signalsEmpty')}
                  hrefForType={(type) =>
                    `${home}/coherence?type=${encodeURIComponent(type)}`
                  }
                />
              </div>
            </Panel>
          );
        }
        if (section === 'activity') {
          const activity = (
            <section key="activity" className="min-w-0">
              <div className="flex w-full flex-wrap items-end justify-between gap-3">
                <h2 className={SECTION_TITLE}>
                  {overviewTitle('activity') ?? t('lastActivityTitle')}
                </h2>
                <Link
                  href={`${home}/agreements`}
                  className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
                >
                  {t('open')}
                </Link>
              </div>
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
          if (!calendarBesideActivity) return activity;
          return (
            <div
              key="activity"
              className="grid min-w-0 items-start gap-12 lg:grid-cols-2"
            >
              {activity}
              <OverviewMonth
                spaceSlug={spaceSlug}
                title={overviewTitle('calendar') ?? tCommon('Calendar')}
                href={`${home}/calendar`}
                openLabel={t('open')}
              />
            </div>
          );
        }
        if (section === 'calendar') {
          if (calendarBesideActivity) return null;
          return (
            <OverviewMonth
              key="calendar"
              spaceSlug={spaceSlug}
              title={overviewTitle('calendar') ?? tCommon('Calendar')}
              href={`${home}/calendar`}
              openLabel={t('open')}
            />
          );
        }
        if (section === 'governance') {
          return (
            <Panel
              key="governance"
              bare
              title={overviewTitle('governance') ?? t('governanceTitle')}
              href={`${home}/agreements`}
              openLabel={t('open')}
            >
              <SpaceGovernanceCharts spaceSlug={spaceSlug} />
            </Panel>
          );
        }
        if (section === 'ecosystem' && showEcosystem) {
          return (
            <Panel
              key="ecosystem"
              title={overviewTitle('ecosystem') ?? tNav('ecosystem')}
              href={`${home}/ecosystem-navigation`}
              openLabel={t('open')}
            >
              {spaces.length > 0 ? (
                <p className="mb-3 text-2 text-neutral-11">
                  {t('ecosystemNote', { count: spaces.length })}
                </p>
              ) : null}
              <EcosystemDiagram spaceSlug={spaceSlug} />
            </Panel>
          );
        }
        if (section === 'treasury' && showTreasury) {
          return (
            <Panel
              key="treasury"
              title={overviewTitle('treasury') ?? t('treasuryTitle')}
              href={`${home}/treasury`}
              openLabel={t('open')}
            >
              {treasuryLoading ? (
                <RowsSkeleton />
              ) : assets.length === 0 ? (
                <Quiet>{t('treasuryEmpty')}</Quiet>
              ) : (
                <>
                  <div className="grid gap-3 lg:grid-cols-3">
                    <div className="flex min-w-0 flex-col gap-4 border border-border p-3">
                      <div className="min-w-0">
                        <span
                          className="block truncate text-3 tabular-nums text-foreground"
                          style={{ fontFamily: 'var(--font-family-heading)' }}
                        >
                          {formatFromUsd(treasuryBalance)}
                        </span>
                        <span className="mt-1 block truncate text-1 uppercase tracking-[0.12em] text-neutral-11">
                          {t('treasuryTotal')}
                        </span>
                      </div>
                      <ul className="grid grid-cols-2 gap-3">
                        {[...spaceTokens.slice(0, 3), ...liquidTokens].map(
                          (asset) => (
                            <li
                              key={asset.address || asset.symbol}
                              className="min-w-0"
                            >
                              <span
                                className="block truncate text-3 tabular-nums text-foreground"
                                style={{
                                  fontFamily: 'var(--font-family-heading)',
                                }}
                              >
                                {format.number(asset.value, {
                                  minimumFractionDigits: isLiquidNonHypha(asset)
                                    ? 2
                                    : 0,
                                  maximumFractionDigits:
                                    isLiquidNonHypha(asset) || asset.value < 100
                                      ? 2
                                      : 0,
                                })}
                              </span>
                              <span className="mt-1 block truncate text-1 text-neutral-11">
                                {asset.symbol}
                              </span>
                            </li>
                          ),
                        )}
                      </ul>
                    </div>
                    <div className="flex min-w-0 items-center gap-4 border border-border p-3">
                      {distributionChart.length > 0 ? (
                        <>
                          {distributionChart.length > 1 ? (
                            <svg
                              viewBox="-1.08 -1.08 2.16 2.16"
                              className="h-28 w-28 shrink-0"
                              role="img"
                              aria-label={t('distributionTitle')}
                            >
                              {distributionChart.map((wedge) => (
                                <path
                                  key={wedge.key}
                                  d={pieWedge(wedge.start, wedge.end)}
                                  fill={wedge.fill}
                                  stroke="var(--background)"
                                  strokeWidth={0.03}
                                >
                                  {wedge.listed ? (
                                    <title>
                                      {`${wedge.symbol} ${format.number(
                                        wedge.share,
                                        {
                                          style: 'percent',
                                          maximumFractionDigits:
                                            wedge.share < 0.01 ? 1 : 0,
                                        },
                                      )}`}
                                    </title>
                                  ) : null}
                                </path>
                              ))}
                            </svg>
                          ) : null}
                          <div className="min-w-0 flex-1">
                            <p className="text-1 uppercase tracking-[0.12em] text-neutral-11">
                              {t('distributionTitle')}
                            </p>
                            <ul className="mt-2 grid gap-1">
                              {distributionWedges
                                .filter((wedge) => wedge.listed)
                                .map((wedge) => (
                                  <li
                                    key={`share-${wedge.key}`}
                                    className="flex min-w-0 items-center gap-2 text-1 text-neutral-11"
                                  >
                                    <span
                                      className="h-2 w-2 shrink-0"
                                      style={{ background: wedge.fill }}
                                      aria-hidden
                                    />
                                    <span className="min-w-0 flex-1 truncate">
                                      {wedge.symbol}
                                    </span>
                                    <span className="shrink-0 tabular-nums">
                                      {format.number(wedge.share, {
                                        style: 'percent',
                                        maximumFractionDigits:
                                          wedge.share < 0.01 ? 1 : 0,
                                      })}
                                    </span>
                                  </li>
                                ))}
                            </ul>
                          </div>
                        </>
                      ) : (
                        <p className="text-1 uppercase tracking-[0.12em] text-neutral-11">
                          {t('distributionTitle')}
                        </p>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-col gap-3 border border-border p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-1 uppercase tracking-[0.12em] text-neutral-11">
                          {tTreasury('rewardsSection.title')}
                        </p>
                        <Link
                          href={`${home}/treasury?tab=rewards`}
                          className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
                        >
                          {t('open')}
                        </Link>
                      </div>
                      {space?.web3SpaceId != null ? (
                        <SpacePendingRewardsSection
                          web3SpaceId={space.web3SpaceId}
                          compactHeader
                        />
                      ) : (
                        <Quiet>{t('treasuryEmpty')}</Quiet>
                      )}
                    </div>
                  </div>
                  <SpaceTokenHolderDiagrams spaceSlug={spaceSlug} />
                </>
              )}
            </Panel>
          );
        }
        return null;
      })}
    </div>
  );
}
