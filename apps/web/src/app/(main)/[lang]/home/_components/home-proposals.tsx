'use client';

import { ChevronRight, Clock } from 'lucide-react';
import { useNow, useTranslations } from 'next-intl';
import {
  DOCUMENT_LABEL_BADGE_KEYS,
  normalizeProposalDocumentLabel,
} from '@hypha-platform/core/client';
import {
  proposalTimeLeft,
  type MemberHomeProposal,
} from '@hypha-platform/core/member-home-feed';
import { SPACE_SECTION_NAV_ICONS } from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import { cn } from '@hypha-platform/ui-utils';

import {
  HomeEmptyCard,
  HomeOutlineLink,
  HomeRowsSkeleton,
  HomeScrollList,
  HomeSectionError,
  HomeSectionHeader,
  HomeSpaceLine,
  HomeTag,
} from './home-ui';

export const PROPOSALS_ID = 'proposals';

function useProposalLabel() {
  const tAgreementFlow = useTranslations('AgreementFlow');
  return (label: string | null) => {
    const canonical = normalizeProposalDocumentLabel(label ?? undefined);
    if (!canonical) return label?.trim() || null;
    const key = DOCUMENT_LABEL_BADGE_KEYS[canonical];
    return key ? tAgreementFlow(key as never) : canonical;
  };
}

function useTimeLeftLabel() {
  const t = useTranslations('HomeFeed');
  const now = useNow({ updateInterval: 60_000 });
  return (endsAt: string | null) => {
    if (!endsAt) return t('timeLeftUnknown');
    const left = proposalTimeLeft(endsAt, now);
    if (!left) return t('timeLeftClosing');
    if (left.days > 0) {
      return left.hours > 0
        ? t('timeLeftDaysHours', { days: left.days, hours: left.hours })
        : t('timeLeftDays', { days: left.days });
    }
    if (left.hours > 0) {
      return t('timeLeftHoursMinutes', {
        hours: left.hours,
        minutes: left.minutes,
      });
    }
    return t('timeLeftMinutes', { minutes: Math.max(1, left.minutes) });
  };
}

/** Space, title, type and time left. No tallies, quorum or vote buttons. */
export function HomeProposalRow({
  proposal,
  onOpen,
}: {
  proposal: MemberHomeProposal;
  onOpen: (proposal: MemberHomeProposal) => void;
}) {
  const t = useTranslations('HomeFeed');
  const labelOf = useProposalLabel();
  const timeLeftOf = useTimeLeftLabel();
  const label = labelOf(proposal.label);
  const title = proposal.title || t('untitledProposal');
  return (
    <button
      type="button"
      onClick={() => onOpen(proposal)}
      aria-label={t('openProposal', { title })}
      data-testid="home-proposal-row"
      className="group flex w-full min-w-0 items-center gap-4 border-b border-border bg-card px-5 py-4 text-left transition-colors last:border-b-0 hover:bg-secondary/60"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <HomeSpaceLine
          logo={proposal.spaceLogo}
          title={proposal.spaceTitle}
          size={24}
          textClassName="text-[11px] font-medium"
        />
        <span className="min-w-0 text-[15px] font-medium text-foreground">
          {title}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-2.5">
          {label ? <HomeTag>{label}</HomeTag> : null}
          <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
            <Clock className="size-3" strokeWidth={1.5} aria-hidden />
            {timeLeftOf(proposal.endsAt)}
          </span>
        </span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
        strokeWidth={1.5}
        aria-hidden
      />
    </button>
  );
}

export function HomeProposalList({
  proposals,
  onOpen,
  className,
}: {
  proposals: MemberHomeProposal[];
  onOpen: (proposal: MemberHomeProposal) => void;
  className?: string;
}) {
  return (
    <div
      className={cn('flex min-w-0 flex-col border border-border', className)}
    >
      {proposals.map((proposal) => (
        <HomeProposalRow
          key={proposal.id}
          proposal={proposal}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

/** Frame 02: you have spaces, and nothing waits for your vote. */
export function HomeProposalsEmpty({ lang }: { lang: Locale }) {
  const t = useTranslations('HomeFeed');
  return (
    <HomeEmptyCard
      title={t('proposalsEmptyTitle')}
      body={t('proposalsEmptyBody')}
      action={
        <HomeOutlineLink href={`/${lang}/home/proposals`}>
          {t('viewAgreements')}
        </HomeOutlineLink>
      }
    />
  );
}

export function HomeProposalsSection({
  lang,
  proposals,
  loading,
  failed,
  onRetry,
  onOpen,
}: {
  lang: Locale;
  proposals: MemberHomeProposal[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onOpen: (proposal: MemberHomeProposal) => void;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby={PROPOSALS_ID}
    >
      <HomeSectionHeader
        id={PROPOSALS_ID}
        title={t('proposalsTitle', { count: proposals.length })}
        icon={SPACE_SECTION_NAV_ICONS.agreements}
        seeAllHref={`/${lang}/home/proposals`}
      />
      {loading ? (
        <HomeRowsSkeleton rowHeight={111} />
      ) : failed ? (
        <HomeSectionError section={t('sectionProposals')} onRetry={onRetry} />
      ) : proposals.length === 0 ? (
        <HomeProposalsEmpty lang={lang} />
      ) : (
        <HomeScrollList maxHeight={300} label={t('proposalsList')}>
          <HomeProposalList proposals={proposals} onOpen={onOpen} />
        </HomeScrollList>
      )}
    </section>
  );
}
