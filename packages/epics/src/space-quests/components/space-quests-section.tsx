'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import {
  DEFAULT_SIGNAL_WORKFLOW,
  formatQuestCalendarDate,
  isRejectedProposedQuest,
  questHealthDisplay,
  questListBucket,
  resolveEffectiveBoard,
  spaceQuestDetailHref,
  useSignalWorkflow,
  useSpaceProposalsWeb3Rpc,
  useWithdrawnProposalsWeb3Rpc,
  type QuestHealthState,
  type QuestRecord,
  useMe,
  useSpaceBySlug,
  type QuestListFilter,
} from '@hypha-platform/core/client';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  ScrollableTabsList,
  Skeleton,
  Tabs,
  TabsTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Flag } from 'lucide-react';
import { ExpandableToolbarSearch } from '../../common/expandable-toolbar-search';
import {
  FeedFilterMenu,
  FeedFilterMenuLabel,
} from '../../common/feed-filter-menu';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import { FilterMultiSelect } from '../../coherence/components/signal-feed-filters';
import { useSpaceDocumentsWithStatuses } from '../../governance/hooks/use-space-documents-with-statuses';
import { SpaceEmptyCard } from '../../common/space-empty-card';
import { ActionGate, useActionStatus } from '../../common/action-capabilities';
import { useSpaceMenuLabel } from '../../common/use-named-space-screen';
import { PersonAvatar } from '../../people/components/person-avatar';
import {
  DEFAULT_QUEST_FEED_LAYOUT,
  readStoredQuestFeedLayout,
  writeStoredQuestFeedLayout,
  type QuestFeedLayout,
} from '../utils/quest-feed-layout';
import { questUpdateOneLine } from '../utils/quest-update-one-line';
import { QuestFeedLayoutToggle } from './quest-feed-layout-toggle';
import { QuestStatusBadge } from './quest-status-badge';
import { useCanMutateInSpace } from '../../spaces/hooks/use-can-mutate-in-space.web3.rpc';
import {
  questDomainChoices,
  questDomainDotClass,
  stampQuestsFromAgreementDocuments,
  withChainRejectedProposals,
  type QuestDomainChoice,
} from '../utils/quest-board-groups';
import {
  deleteQuestDraftRequest,
  findQuestSpaceMember,
  useMyQuestDrafts,
  useQuestSpaceMembers,
  useSpaceQuests,
  type QuestSpaceMember,
} from '../hooks/use-space-quests';
import { questRichTextPlain } from '../utils/quest-rich-text';

function chainSpaceId(value: unknown): number | null {
  const id =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
      ? Number(value)
      : Number.NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function showQuestHealthTag(
  quest: Pick<QuestRecord, 'status' | 'proposalStatus'>,
): boolean {
  return quest.status !== 'completed' && !isRejectedProposedQuest(quest);
}

export function healthBadgeMeta(state: QuestHealthState): {
  dotClass: string;
  textClass: string;
  label: string;
} {
  switch (state) {
    case 'at_risk':
      return {
        dotClass: 'bg-warning-9',
        textClass: 'text-warning-11',
        label: 'At risk',
      };
    case 'off_track':
      return {
        // error-11 / error-9 stay clear without the harsh custom coral red.
        dotClass: 'bg-error-9',
        textClass: 'text-error-11',
        label: 'Off track',
      };
    default:
      return {
        dotClass: 'bg-success-9',
        textClass: 'text-success-11',
        label: 'On track',
      };
  }
}

export function formatRelativeTimeShort(
  iso: string | null | undefined,
): string {
  if (!iso) return 'just now';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 90) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 14) return `${diffDays}d ago`;
  const diffWeeks = Math.floor(diffDays / 7);
  return `${diffWeeks}w ago`;
}

function milestoneProgressMeta(quest: QuestRecord): {
  label: string;
  percent: number;
} {
  const total = quest.milestones.length;
  if (quest.status === 'proposed') {
    return { label: total === 0 ? '—' : `M1 of ${total}`, percent: 0 };
  }
  if (total === 0) {
    return { label: '—', percent: 2 };
  }
  const doneCount = quest.milestones.filter((m) => m.status === 'done').length;
  const inProgressIndex = quest.milestones.findIndex(
    (m) => m.status === 'in_progress',
  );
  const currentMilestone =
    quest.status === 'completed' || doneCount === total
      ? total
      : inProgressIndex >= 0
      ? inProgressIndex + 1
      : Math.min(total, doneCount + 1);
  const rawPercent =
    quest.status === 'completed' || doneCount === total
      ? 100
      : Math.max(12, Math.round(((doneCount + 0.5) / total) * 100));
  return {
    label: `M${currentMilestone} of ${total}`,
    percent: Math.min(100, rawPercent),
  };
}

export function questCardTargetLabel(
  targetDate: string | null | undefined,
  locale: string,
): string | null {
  const raw = targetDate?.trim() ?? '';
  if (!raw) return null;
  const formatted = formatQuestCalendarDate(raw, locale).trim();
  return formatted ? `Target ${formatted}` : null;
}

/** Same title treatment as space tab `TabScreenTitle` (`craft-page-title text-6 font-medium`). */
export const QUEST_LIST_TITLE_CLASS =
  'craft-page-title min-w-0 text-6 font-medium';

export const QUEST_LIST_GRID_CLASS =
  'grid min-w-0 grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3 [grid-auto-rows:1fr]';

/** Same order as the agreements status tabs, with On voting in place of Proposed. */
const QUEST_STATUS_TABS = [
  'proposed',
  'active',
  'paused',
  'completed',
  'rejected',
] as const satisfies readonly QuestListFilter[];

function cardHealth(quest: QuestRecord): {
  dotClass: string;
  textClass: string;
  label: string;
} {
  const display = questHealthDisplay(quest);
  if (display.notStarted) {
    return {
      dotClass: 'bg-neutral-9',
      textClass: 'text-neutral-11',
      label: display.label,
    };
  }
  const meta = healthBadgeMeta(display.state ?? 'on_track');
  return { ...meta, label: display.label };
}

function latestCardUpdateLine(
  quest: QuestRecord,
  proposalRejectedLabel: string,
): string {
  const latest = quest.updates[0];
  if (isRejectedProposedQuest(quest)) {
    const name = latest?.authorName || quest.leadName || 'Participant';
    const first = name.split(' ')[0] || 'Participant';
    const rel = latest ? formatRelativeTimeShort(latest.createdAt) : 'just now';
    return `${first} · ${rel}: ${proposalRejectedLabel}`;
  }
  if (!latest) {
    const first = (quest.leadName || 'Participant').split(' ')[0];
    return quest.status === 'proposed'
      ? `${first} · just now: proposed, waiting for votes`
      : `${first} · recently: quest active`;
  }
  const first = (latest.authorName || 'Participant').split(' ')[0];
  const rel = formatRelativeTimeShort(latest.createdAt);
  const linkSuffix =
    latest.links[0]?.label && !latest.text.includes(latest.links[0].label)
      ? ` — ${latest.links[0].label}`
      : '';
  const text = questUpdateOneLine(latest.text).replace(/\.$/, '');
  return `${first} · ${rel}: ${text}${linkSuffix}`;
}

function questLeadPortrait(
  quest: QuestRecord,
  spaceMembers: readonly QuestSpaceMember[],
): { avatarSrc?: string; personId?: number } {
  const leadName = quest.leadName.trim().toLowerCase();
  const lead =
    quest.members.find((member) => member.isLead) ??
    quest.members.find(
      (member) => member.memberName.trim().toLowerCase() === leadName,
    );
  const roster = findQuestSpaceMember(spaceMembers, {
    personId: lead?.personId ?? quest.leadPersonId,
    name: quest.leadName,
  });
  const avatarSrc =
    lead?.memberAvatarUrl?.trim() ||
    quest.leadAvatarUrl?.trim() ||
    roster?.avatarUrl?.trim() ||
    undefined;
  const personId =
    (lead?.personId && lead.personId > 0 ? lead.personId : undefined) ??
    (quest.leadPersonId && quest.leadPersonId > 0
      ? quest.leadPersonId
      : undefined) ??
    roster?.personId;
  return { avatarSrc: avatarSrc || undefined, personId };
}

export function QuestCard({
  quest,
  href,
  locale = 'en',
  spaceMembers = [],
  domain = null,
  className,
}: {
  quest: QuestRecord;
  href: string;
  locale?: string;
  spaceMembers?: readonly QuestSpaceMember[];
  domain?: QuestDomainChoice | null;
  className?: string;
}) {
  const t = useTranslations('SpaceQuests');
  const health = cardHealth(quest);
  const progress = milestoneProgressMeta(quest);
  const leadName = quest.leadName.trim();
  const leadInitial = leadName[0]?.toUpperCase() ?? '';
  const leadPortrait = questLeadPortrait(quest, spaceMembers);
  const goalPlain = questRichTextPlain(quest.goal);
  const targetLabel = questCardTargetLabel(quest.targetDate, locale);

  return (
    <Link
      href={href}
      data-testid={`quest-card-${quest.slug}`}
      className={cn(
        'craft-card-interactive group flex h-full min-w-0 w-full max-w-full flex-col gap-2 border-border/50 p-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:gap-2.5 sm:p-3.5',
        className,
      )}
    >
      <div className="flex h-7 shrink-0 flex-nowrap items-center justify-between gap-2 overflow-hidden sm:h-8">
        <QuestStatusBadge quest={quest} />
        {showQuestHealthTag(quest) ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
            <span
              className={cn('size-1.5 shrink-0 rounded-full', health.dotClass)}
              aria-hidden
            />
            <span className={health.textClass}>{health.label}</span>
          </span>
        ) : null}
      </div>

      <h2
        data-testid={`quest-card-title-${quest.slug}`}
        className="line-clamp-2 h-[2lh] shrink-0 break-words text-[17px] font-medium leading-snug tracking-[-0.01em] text-foreground [overflow-wrap:anywhere] sm:text-4 sm:leading-tight sm:tracking-tight"
        style={{ fontFamily: 'var(--font-family-heading)' }}
      >
        {quest.name}
      </h2>
      {domain ? (
        <span
          className="inline-flex h-5 shrink-0 items-center gap-1.5 text-[12px] text-muted-foreground"
          data-testid={`quest-card-domain-${quest.slug}`}
        >
          <span
            className={cn(
              'size-1.5 shrink-0 rounded-full',
              questDomainDotClass(domain.color),
            )}
            aria-hidden
          />
          {domain.name}
        </span>
      ) : null}
      <p
        data-testid={`quest-card-goal-${quest.slug}`}
        className="line-clamp-2 h-[2lh] shrink-0 break-words text-[12px] leading-snug text-muted-foreground [overflow-wrap:anywhere] sm:text-[13px] sm:leading-relaxed"
      >
        {goalPlain}
      </p>

      <div
        className="flex h-5 shrink-0 min-w-0 items-center gap-1.5"
        data-testid={`quest-card-lead-${quest.slug}`}
      >
        {leadName ? (
          <>
            {leadPortrait.avatarSrc ? (
              <PersonAvatar
                size="sm"
                shape="circle"
                showPresence={false}
                avatarSrc={leadPortrait.avatarSrc}
                userName={leadName}
                personId={leadPortrait.personId}
                className="h-5 w-5"
              />
            ) : (
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-foreground/90 text-[9px] font-medium text-background">
                {leadInitial}
              </span>
            )}
            <span className="min-w-0 truncate text-[12px] font-medium text-foreground">
              {leadName}
            </span>
          </>
        ) : null}
      </div>
      <p
        className="flex h-5 min-w-0 shrink-0 items-center truncate text-[12px] text-muted-foreground"
        data-testid={`quest-card-target-${quest.slug}`}
      >
        {targetLabel ?? ''}
      </p>

      <div
        className="flex shrink-0 items-center gap-2.5"
        data-testid={`quest-card-progress-${quest.slug}`}
      >
        <div className="h-1 flex-1 overflow-hidden bg-foreground/10">
          <div
            className="h-full bg-foreground/70 transition-[width]"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
        <span className="shrink-0 text-[12px] font-medium tabular-nums text-foreground">
          {progress.label}
        </span>
      </div>

      <div
        className="mt-auto shrink-0 border-t border-border/50 pt-2"
        data-testid={`quest-card-footer-${quest.slug}`}
      >
        <p className="line-clamp-2 h-[2lh] break-words text-[12px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
          {latestCardUpdateLine(quest, t('activity.proposalRejected'))}
        </p>
      </div>
    </Link>
  );
}

export function QuestRow({
  quest,
  href,
  locale = 'en',
  spaceMembers = [],
  domain = null,
  className,
}: {
  quest: QuestRecord;
  href: string;
  locale?: string;
  spaceMembers?: readonly QuestSpaceMember[];
  domain?: QuestDomainChoice | null;
  className?: string;
}) {
  const health = cardHealth(quest);
  const progress = milestoneProgressMeta(quest);
  const leadName = quest.leadName.trim();
  const leadInitial = leadName[0]?.toUpperCase() ?? '';
  const leadPortrait = questLeadPortrait(quest, spaceMembers);
  const goalPlain = questRichTextPlain(quest.goal);
  const targetLabel = questCardTargetLabel(quest.targetDate, locale);

  return (
    <Link
      href={href}
      data-testid={`quest-row-${quest.slug}`}
      className={cn(
        'craft-card-interactive group flex min-w-0 flex-col gap-1.5 border-border/50 px-3 py-2.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:px-3.5 sm:py-3',
        className,
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <QuestStatusBadge quest={quest} />
          {domain ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  questDomainDotClass(domain.color),
                )}
                aria-hidden
              />
              <span className="truncate">{domain.name}</span>
            </span>
          ) : null}
        </div>
        {showQuestHealthTag(quest) ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
            <span
              className={cn('size-1.5 shrink-0 rounded-full', health.dotClass)}
              aria-hidden
            />
            <span className={health.textClass}>{health.label}</span>
          </span>
        ) : null}
      </div>
      <h2
        className="line-clamp-2 text-[17px] font-medium leading-snug tracking-[-0.01em] text-foreground sm:truncate sm:text-4 sm:leading-tight sm:tracking-tight"
        style={{ fontFamily: 'var(--font-family-heading)' }}
      >
        {quest.name}
      </h2>
      {goalPlain ? (
        <p className="line-clamp-1 text-[12px] leading-snug text-muted-foreground sm:truncate sm:text-[13px] sm:leading-relaxed">
          {goalPlain}
        </p>
      ) : null}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
        {leadName ? (
          <span
            className="inline-flex min-w-0 items-center gap-1.5"
            data-testid={`quest-row-lead-${quest.slug}`}
          >
            {leadPortrait.avatarSrc ? (
              <PersonAvatar
                size="sm"
                shape="circle"
                showPresence={false}
                avatarSrc={leadPortrait.avatarSrc}
                userName={leadName}
                personId={leadPortrait.personId}
                className="h-5 w-5"
              />
            ) : (
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-foreground/90 text-[9px] font-medium text-background">
                {leadInitial}
              </span>
            )}
            <span className="truncate font-medium text-foreground">
              {leadName}
            </span>
          </span>
        ) : null}
        {targetLabel ? <span className="shrink-0">{targetLabel}</span> : null}
        <span className="inline-flex w-full shrink-0 items-center gap-2 sm:ml-auto sm:w-auto">
          <span className="h-1 min-w-0 flex-1 overflow-hidden bg-foreground/10 sm:w-16 sm:flex-none">
            <span
              className="block h-full bg-foreground/70"
              style={{ width: `${progress.percent}%` }}
            />
          </span>
          <span className="font-medium tabular-nums text-foreground">
            {progress.label}
          </span>
        </span>
      </div>
    </Link>
  );
}

export function SpaceQuestsSection({ spaceSlug }: { spaceSlug: string }) {
  const locale = useLocale();
  const t = useTranslations('SpaceQuests');
  const tCommon = useTranslations('Common');
  const tCoherence = useTranslations('CoherenceTab');
  const { getAccessToken } = useAuthentication();
  const { person } = useMe();
  const { space } = useSpaceBySlug(spaceSlug);
  const screenTitle = useSpaceMenuLabel(spaceSlug, 'quests');
  const web3SpaceId = chainSpaceId(space?.web3SpaceId);
  const { spaceProposalsIds } = useSpaceProposalsWeb3Rpc({
    spaceId: web3SpaceId,
  });
  const { documents } = useSpaceDocumentsWithStatuses({
    spaceId: web3SpaceId,
    spaceSlug,
  });
  const { withdrawnProposalsIds } = useWithdrawnProposalsWeb3Rpc({
    spaceId: web3SpaceId,
  });
  const { canMutate } = useCanMutateInSpace({ spaceSlug, space });
  const { overview, isLoading, error, refresh } = useSpaceQuests(spaceSlug);
  const { workflow } = useSignalWorkflow(spaceSlug);
  // Drafts belong to the create flow: where it is not live (white label), they
  // are neither fetched nor shown. Always live on the main app.
  const createLive = useActionStatus('create-quest') === 'live';
  const { drafts, visible: draftsVisible } = useMyQuestDrafts(spaceSlug, {
    enabled: createLive,
  });
  const spaceMembers = useQuestSpaceMembers(spaceSlug);
  const [status, setStatus] = useState<QuestListFilter>('active');
  const [search, setSearch] = useState('');
  const [personIds, setPersonIds] = useState<number[]>([]);
  const [domainSlugs, setDomainSlugs] = useState<string[]>([]);
  const [draftToDelete, setDraftToDelete] = useState<number | null>(null);
  const [draftDeleteError, setDraftDeleteError] = useState<string | null>(null);
  const [layout, setLayout] = useState<QuestFeedLayout>(
    DEFAULT_QUEST_FEED_LAYOUT,
  );
  useLayoutEffect(() => {
    setLayout(readStoredQuestFeedLayout());
  }, []);
  const handleLayoutChange = useCallback((next: QuestFeedLayout) => {
    setLayout(next);
    writeStoredQuestFeedLayout(next);
  }, []);

  useEffect(() => {
    if (!draftDeleteError) return;
    const timer = window.setTimeout(() => setDraftDeleteError(null), 6000);
    return () => window.clearTimeout(timer);
  }, [draftDeleteError]);

  const quests = useMemo(
    () =>
      stampQuestsFromAgreementDocuments(
        withChainRejectedProposals(
          overview?.quests ?? [],
          spaceProposalsIds?.rejected,
          withdrawnProposalsIds,
          spaceProposalsIds?.accepted,
        ),
        documents,
      ),
    [documents, overview, spaceProposalsIds, withdrawnProposalsIds],
  );
  const counts = overview?.counts ?? {
    active: 0,
    proposed: 0,
    paused: 0,
    completed: 0,
    rejected: 0,
    archived: 0,
    total: 0,
  };

  const domains = useMemo(() => questDomainChoices(workflow), [workflow]);
  const people = useMemo(
    () =>
      [...spaceMembers].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
      ),
    [spaceMembers],
  );
  const workflowConfig = workflow ?? DEFAULT_SIGNAL_WORKFLOW;

  const statusCounts = useMemo(() => {
    const next: Record<(typeof QUEST_STATUS_TABS)[number], number> = {
      proposed: 0,
      active: 0,
      paused: 0,
      completed: 0,
      rejected: 0,
    };
    for (const quest of quests) {
      const bucket = questListBucket(quest);
      if (bucket === 'archived' || bucket === 'unpublished') continue;
      next[bucket] += 1;
    }
    return next;
  }, [quests]);
  const domainBySlug = useMemo(
    () => new Map(domains.map((domain) => [domain.slug, domain])),
    [domains],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quests
      .filter((quest) => questListBucket(quest) === status)
      .filter((quest) => {
        if (
          q &&
          !quest.name.toLowerCase().includes(q) &&
          !quest.goal.toLowerCase().includes(q) &&
          !quest.leadName.toLowerCase().includes(q)
        ) {
          return false;
        }
        // Match signals: people filter is creator only — not lead or members.
        if (
          personIds.length > 0 &&
          (quest.creatorPersonId == null ||
            !personIds.includes(quest.creatorPersonId))
        ) {
          return false;
        }
        if (domainSlugs.length > 0) {
          const board = resolveEffectiveBoard(quest.domain, workflowConfig);
          if (!domainSlugs.includes(board)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.latestUpdateAt).getTime() -
          new Date(a.latestUpdateAt).getTime(),
      );
  }, [domainSlugs, personIds, quests, search, status, workflowConfig]);

  const visibleDrafts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drafts.filter((draft) => {
      if (!q) return true;
      return draft.name.toLowerCase().includes(q);
    });
  }, [drafts, search]);

  const newQuestHref = `/${locale}/dho/${spaceSlug}/quests/new?fresh=1`;

  const confirmDeleteDraft = () => {
    if (draftToDelete == null) return;
    const draftId = draftToDelete;
    setDraftToDelete(null);
    setDraftDeleteError(null);
    void Promise.resolve(
      deleteQuestDraftRequest({
        spaceSlug,
        draftId,
        getAccessToken,
      }),
    ).catch(() => {
      setDraftDeleteError(t('drafts.deleteFailed'));
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <div
          className={
            layout === 'list'
              ? 'flex flex-col gap-2'
              : 'grid gap-4 md:grid-cols-2 xl:grid-cols-3'
          }
        >
          {Array.from({ length: layout === 'list' ? 4 : 6 }).map((_, index) => (
            <Skeleton
              key={index}
              className={layout === 'list' ? 'h-24 w-full' : 'h-48 w-full'}
            />
          ))}
        </div>
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="border border-error-6 bg-background-2 px-4 py-6">
        <p className="text-2 text-error-11">{t('error.load')}</p>
        <Button
          type="button"
          className="mt-3"
          variant="outline"
          colorVariant="neutral"
          onClick={() => void refresh()}
        >
          {t('error.retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {draftDeleteError ? (
        <div
          role="alert"
          data-testid="quest-draft-delete-error"
          className="fixed bottom-4 left-1/2 z-50 max-w-sm -translate-x-1/2 border border-error-6 bg-background px-4 py-2 text-sm text-error-11"
        >
          {draftDeleteError}
        </div>
      ) : null}
      <header className="flex w-full flex-wrap items-center justify-between gap-3">
        <h1 className={QUEST_LIST_TITLE_CLASS}>
          {screenTitle}
          <span className="ml-2 text-4 font-normal text-muted-foreground">
            | {new Intl.NumberFormat(locale).format(counts.total)}
          </span>
        </h1>
      </header>

      <Tabs
        value={status}
        onValueChange={(value) => {
          if ((QUEST_STATUS_TABS as readonly string[]).includes(value)) {
            setStatus(value as QuestListFilter);
          }
        }}
        className="w-full"
      >
        <ScrollableTabsList
          triggerVariant="switch"
          aria-label={t('filters.status')}
          data-testid="quest-status-tabs"
        >
          {QUEST_STATUS_TABS.map((key) => (
            <TabsTrigger
              key={key}
              value={key}
              variant="switch"
              data-testid={`quest-status-${key}`}
            >
              <span className="inline-flex items-center gap-1">
                <span>
                  {key === 'proposed'
                    ? t('filters.onVoting')
                    : t(`filters.${key}`)}
                </span>
                <span className="text-xs text-muted-foreground">
                  ({new Intl.NumberFormat(locale).format(statusCounts[key])})
                </span>
              </span>
            </TabsTrigger>
          ))}
        </ScrollableTabsList>
      </Tabs>

      <div
        className="relative flex w-full min-w-0 items-center gap-3"
        data-testid="quest-list-toolbar"
      >
        <ExpandableToolbarSearch
          value={search}
          onChange={setSearch}
          placeholder={t('searchPlaceholder')}
          ariaLabel={t('searchPlaceholder')}
          testId="search-quests-input"
        />
        <FeedFilterMenu
          label={t('filters.label')}
          active={personIds.length > 0 || domainSlugs.length > 0}
          testId="quest-feed-filter-button"
        >
          <div className="grid gap-2" data-testid="quest-feed-filters">
            <FeedFilterMenuLabel>{t('filters.label')}</FeedFilterMenuLabel>
            <FilterMultiSelect
              testId="quest-people-pill"
              placeholder={t('filters.people')}
              options={people.map((person) => ({
                value: String(person.personId),
                label: person.name,
              }))}
              value={personIds.map(String)}
              searchPlaceholder={t('filters.searchPeople')}
              labels={{
                close: tCommon('close'),
                noResults: t('filters.noPeople'),
              }}
              onValueChange={(values) =>
                setPersonIds(
                  values
                    .map((value) => Number(value))
                    .filter((id) => Number.isInteger(id) && id > 0),
                )
              }
            />
            <FilterMultiSelect
              testId="quest-domain-pill"
              placeholder={t('filters.domain')}
              options={domains.map((domain) => ({
                value: domain.slug,
                label: domain.name,
              }))}
              value={domainSlugs}
              searchPlaceholder={tCoherence('filterOptionSearch')}
              labels={{
                close: tCommon('close'),
                noResults: tCoherence('filterNoResults'),
              }}
              onValueChange={setDomainSlugs}
            />
          </div>
        </FeedFilterMenu>
        <QuestFeedLayoutToggle layout={layout} onChange={handleLayoutChange} />
        {canMutate ? (
          <ActionGate
            kind="create-quest"
            fullAppPath={newQuestHref}
            label={t('newQuest')}
            className="shrink-0"
          >
            <Button
              asChild
              className="shrink-0 bg-foreground text-background hover:bg-foreground/90"
              data-space-primary=""
              data-testid="new-quest-button"
            >
              <Link href={newQuestHref}>{t('newQuest')}</Link>
            </Button>
          </ActionGate>
        ) : null}
      </div>

      {draftsVisible && visibleDrafts.length > 0 ? (
        <div className="space-y-2" data-testid="quest-drafts-list">
          <h2 className="text-1 font-medium uppercase tracking-[0.12em] text-neutral-11">
            {t('filters.drafts')}
          </h2>
          {visibleDrafts.map((draft) => (
            <div
              key={draft.id}
              data-testid={`quest-draft-${draft.id}`}
              className="flex flex-wrap items-center justify-between gap-3 border border-border bg-background px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {draft.name.trim() || t('drafts.untitled')}
                </p>
                <p className="text-xs text-neutral-11">
                  {draft.authorName}
                  {draft.authorName ? ' · ' : ''}
                  {t('drafts.edited', {
                    when: formatRelativeTimeShort(draft.updatedAt),
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button asChild variant="outline" className="rounded-none">
                  <Link
                    href={`/${locale}/dho/${spaceSlug}/quests/new?draft=${draft.id}`}
                    data-testid={`continue-quest-draft-${draft.id}`}
                  >
                    {t('drafts.continue')}
                  </Link>
                </Button>
                {person?.id === draft.authorPersonId ? (
                  <Button
                    type="button"
                    variant="outline"
                    colorVariant="neutral"
                    className="rounded-none"
                    onClick={() => setDraftToDelete(draft.id)}
                    data-testid={`delete-quest-draft-${draft.id}`}
                  >
                    {t('drafts.delete')}
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {quests.every((quest) => {
        const bucket = questListBucket(quest);
        return bucket === 'archived' || bucket === 'unpublished';
      }) &&
      !search.trim() &&
      personIds.length === 0 &&
      domainSlugs.length === 0 ? (
        <SpaceEmptyCard
          icon={Flag}
          title={t('empty.title')}
          description={t('empty.description')}
          action={
            canMutate ? (
              <ActionGate
                kind="create-quest"
                fullAppPath={newQuestHref}
                label={t('newQuest')}
              >
                <Button
                  asChild
                  className="bg-foreground text-background hover:bg-foreground/90"
                  data-space-primary=""
                >
                  <Link href={newQuestHref}>{t('newQuest')}</Link>
                </Button>
              </ActionGate>
            ) : null
          }
        />
      ) : filtered.length === 0 ? (
        <p className="px-1 py-6 text-center text-2 text-muted-foreground">
          {t('empty.filtered')}
        </p>
      ) : (
        <div
          className={
            layout === 'list'
              ? 'flex min-w-0 flex-col gap-2'
              : QUEST_LIST_GRID_CLASS
          }
          data-testid={layout === 'list' ? 'quest-list' : 'quest-list-grid'}
        >
          {filtered.map((quest) => {
            const domain = workflow?.boards?.length
              ? domainBySlug.get(
                  resolveEffectiveBoard(quest.domain, workflowConfig),
                ) ?? null
              : null;
            const href = spaceQuestDetailHref(locale, spaceSlug, quest.slug);
            return layout === 'list' ? (
              <QuestRow
                key={quest.slug}
                quest={quest}
                locale={locale}
                spaceMembers={spaceMembers}
                domain={domain}
                href={href}
              />
            ) : (
              <QuestCard
                key={quest.slug}
                quest={quest}
                locale={locale}
                spaceMembers={spaceMembers}
                domain={domain}
                href={href}
              />
            );
          })}
        </div>
      )}

      <Dialog
        open={draftToDelete != null}
        onOpenChange={(open) => {
          if (!open) setDraftToDelete(null);
        }}
      >
        <DialogContent
          hideCloseButton
          className="max-w-[480px] rounded-none border border-border bg-background p-6"
        >
          <div className="space-y-4">
            <DialogTitle className="font-display text-[18px] font-bold text-foreground">
              {t('drafts.deleteTitle')}
            </DialogTitle>
            <DialogDescription className="text-[13px] leading-relaxed text-neutral-11">
              {t('drafts.deleteBody')}
            </DialogDescription>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                colorVariant="neutral"
                className="rounded-none"
                onClick={() => setDraftToDelete(null)}
              >
                {t('drafts.cancel')}
              </Button>
              <Button
                type="button"
                className="bg-foreground text-background hover:bg-foreground/90"
                onClick={confirmDeleteDraft}
                data-space-danger=""
                data-testid="confirm-delete-quest-draft"
              >
                {t('drafts.deleteConfirm')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
