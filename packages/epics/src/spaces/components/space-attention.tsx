'use client';

import { useEffect, useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  listSpaceAttentionLead,
  useSpaceBySlug,
  type MemberHomeThreadItem,
  POLL,
} from '@hypha-platform/core/client';
import type { Locale } from '@hypha-platform/i18n';

import { getProposalPath, getSignalPath } from '../../common/get-path-function';
import { useMemberIntelligence } from '../../common/member-intelligence-swr';
import { HOME_REFRESH_EVENT } from '../../people/components/member-home-resume';
import { useSpaceNoun } from '../hooks/use-space-noun';

function stripTags(value: string) {
  let out = '';
  let index = 0;
  while (index < value.length) {
    const open = value.indexOf('<', index);
    if (open === -1) {
      out += value.slice(index);
      break;
    }
    out += value.slice(index, open);
    const close = value.indexOf('>', open + 1);
    if (close === -1) {
      out += value.slice(open);
      break;
    }
    out += ' ';
    index = close + 1;
  }
  return out;
}

function plainSummary(value: string | null | undefined) {
  return stripTags(value ?? '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/[*_`>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function itemHref(lang: Locale, item: MemberHomeThreadItem) {
  return item.kind === 'signal'
    ? getSignalPath(lang, item.spaceSlug, item.slug)
    : getProposalPath(lang, item.spaceSlug, item.slug);
}

export function SpaceAttention({
  lang,
  spaceSlug,
  turn = 0,
  intro,
  title,
}: {
  lang: Locale;
  spaceSlug: string;
  /** Rotates which item leads, so a second visit is not the same card. */
  turn?: number;
  /** The space greeting. It belongs with this section, not above the page. */
  intro?: ReactNode;
  /** A space-chosen title for this section. */
  title?: string;
}) {
  const t = useTranslations('OverviewOps');
  const tCoherence = useTranslations('CoherenceTab');
  const { space } = useSpaceBySlug(spaceSlug);
  const noun = useSpaceNoun(space);
  const { data, isLoading, mutate } = useMemberIntelligence(null, {
    // Votes and signal status changes land elsewhere; keep this tile fresh.
    revalidateOnFocus: false,
    revalidateOnReconnect: true,
    refreshInterval: POLL.BACKGROUND,
  });

  useEffect(() => {
    const refresh = () => {
      void mutate();
    };
    window.addEventListener(HOME_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(HOME_REFRESH_EVENT, refresh);
  }, [mutate]);

  const lead = useMemo(() => {
    if (!data) return null;
    return listSpaceAttentionLead(data, spaceSlug, turn);
  }, [data, spaceSlug, turn]);

  const eyebrow = (item: MemberHomeThreadItem) => {
    if (item.category) {
      const typeKey = `types.${item.category}` as 'types.Need';
      if (tCoherence.has(typeKey)) return tCoherence(typeKey);
      return item.category;
    }
    return item.kind === 'proposal'
      ? tCoherence('documentStates.proposal')
      : tCoherence('signals');
  };

  if (!isLoading && lead == null && intro == null) return null;

  return (
    <section>
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
        {noun.kind === 'space' ? t('nowEyebrow') : noun.nowEyebrow}
      </p>
      <h2 className="craft-page-title mt-2 min-w-0 text-6 font-medium">
        {title?.trim() || t('nowTitle')}
      </h2>
      <div className="mt-4 flex min-w-0 flex-col gap-4">
        {intro ? (
          <div className="min-w-0 border border-border bg-transparent px-4 py-4 sm:px-5 sm:py-5">
            {intro}
          </div>
        ) : null}
        {isLoading ? (
          <div className="grid gap-3 border border-border bg-transparent p-4">
            <div className="h-3 w-16 bg-neutral-3" />
            <div className="h-5 w-2/3 bg-neutral-3" />
            <div className="h-4 w-full bg-neutral-3" />
          </div>
        ) : lead ? (
          <Link
            href={itemHref(lang, lead)}
            className="craft-card-interactive group block min-w-0 border border-border !bg-transparent p-4"
          >
            <span className="text-1 uppercase tracking-[0.12em] text-foreground">
              {lead.kind === 'proposal'
                ? t('nowActionVote')
                : t('nowActionSignal')}
            </span>
            <span className="mt-2 block text-1 text-neutral-11">
              {eyebrow(lead)}
            </span>
            <span
              className="mt-1 block text-3 text-foreground group-hover:underline"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {lead.title}
            </span>
            {plainSummary(lead.summary) ? (
              <span className="mt-2 block line-clamp-4 text-2 text-neutral-11">
                {plainSummary(lead.summary)}
              </span>
            ) : null}
          </Link>
        ) : null}
      </div>
    </section>
  );
}
