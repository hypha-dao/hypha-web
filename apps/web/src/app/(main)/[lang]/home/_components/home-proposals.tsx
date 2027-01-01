'use client';

import { Clock } from 'lucide-react';
import { useNow, useTranslations } from 'next-intl';
import {
  DOCUMENT_LABEL_BADGE_KEYS,
  normalizeProposalDocumentLabel,
} from '@hypha-platform/core/client';
import {
  proposalTimeLeft,
  type MemberHomeProposal,
} from '@hypha-platform/core/member-home-feed';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import { cn } from '@hypha-platform/ui-utils';

import {
  HOME_ROW_LIST,
  HomeRow,
  HomeRowMeta,
  HomeRowTitle,
  HomeSpaceLine,
  HomeTag,
} from './home-ui';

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

/**
 * Space, type, time left and title. The whole row opens the proposal modal,
 * where the vote is cast. No tallies, quorum or vote buttons on the row.
 */
export function HomeProposalRow({
  proposal,
  onOpen,
  slot = 'main',
}: {
  proposal: MemberHomeProposal;
  onOpen: (proposal: MemberHomeProposal) => void;
  slot?: HomeWidgetSlot;
}) {
  const t = useTranslations('HomeFeed');
  const labelOf = useProposalLabel();
  const timeLeftOf = useTimeLeftLabel();
  const label = labelOf(proposal.label);
  const title = proposal.title || t('untitledProposal');
  return (
    <HomeRow
      slot={slot}
      onClick={() => onOpen(proposal)}
      label={t('openProposal', { title })}
      testId="home-proposal-row"
    >
      <HomeRowMeta>
        <HomeSpaceLine
          logo={proposal.spaceLogo}
          title={proposal.spaceTitle}
          size={20}
          textClassName="font-medium text-foreground"
        />
        {label ? <HomeTag>{label}</HomeTag> : null}
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3" strokeWidth={1.5} aria-hidden />
          {timeLeftOf(proposal.endsAt)}
        </span>
      </HomeRowMeta>
      <HomeRowTitle slot={slot}>{title}</HomeRowTitle>
    </HomeRow>
  );
}

/** Every proposal as a row, for the SEE ALL page. */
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
    <div className={cn(HOME_ROW_LIST, className)}>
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
