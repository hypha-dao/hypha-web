'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import {
  officialSectionMarkdown,
  splitLeadParagraph,
  stripMatchingLeadingHeading,
  useProposalDetailsWeb3Rpc,
  type SpaceContextSectionKey,
  type SpaceContextSectionRecord,
} from '@hypha-platform/core/client';
import type { Locale } from '@hypha-platform/i18n';
import { Card, CardTitle } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Trash2, Undo2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  Fragment,
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  InlineText,
  MemoryProse,
} from '../../coherence/components/memory-prose';
import { getProposalPath } from '../../common/get-path-function';
import { useSpaceContextSectionTitle } from '../section-title';
import { useCompassEditable } from '../hooks/use-compass-editable';
import { useDiscussionEnabled } from '../../common/action-capabilities';
import {
  revalidateSpaceContext,
  setSpaceContextRemovalSuggestedRequest,
} from '../hooks/use-space-context';
import {
  SpaceContextChangeBadge,
  SpaceContextStatusChip,
} from './space-context-status-chip';

export type SpaceContextT = ReturnType<typeof useTranslations<'SpaceContext'>>;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const NESTED_CONTROLS =
  'a, button, input, textarea, select, label, [role="button"]';

export function SpaceContextCard({
  section,
  spaceSlug,
  selected,
  featured,
  canMutate = false,
  readOnly = false,
  onOpen,
  onShowDraft,
}: {
  section: SpaceContextSectionRecord;
  spaceSlug: string;
  selected?: boolean;
  featured?: boolean;
  canMutate?: boolean;
  /** Reading only (white label): the section opens to read, not to discuss. */
  readOnly?: boolean;
  onOpen: (key: SpaceContextSectionKey) => void;
  onShowDraft?: (key: SpaceContextSectionKey) => void;
}) {
  const t = useTranslations('SpaceContext');
  const locale = useLocale() as Locale;
  const title = useSpaceContextSectionTitle(section);
  const official = officialSectionMarkdown(section);
  const unofficial = official == null;
  const body = stripMatchingLeadingHeading(
    stripMatchingLeadingHeading(official ?? section.markdown, section.title),
    title,
  );
  const empty = !body.trim();
  const { lead, rest } = splitLeadParagraph(body);
  const proposalHref =
    (section.status === 'proposed' || section.status === 'rejected') &&
    section.proposalSlug
      ? getProposalPath(locale, spaceSlug, section.proposalSlug)
      : null;
  const notice = sectionNotice(section, t);
  const showStatus = section.status !== 'ratified';
  const draftHidden =
    !unofficial && section.hasDraftChanges && !!section.markdown.trim();
  const linkClassName =
    'inline-flex shrink-0 items-center gap-1 text-2 font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

  const openFromSurface = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest(NESTED_CONTROLS)) return;
    // Dragging to select text should not open the section.
    if (window.getSelection()?.toString()) return;
    onOpen(section.sectionKey);
  };

  // Reading only: no removal suggestion unless the delivery enabled `compass`.
  const editable = useCompassEditable(canMutate, readOnly);
  // The card opens the discussion where there is one, the reading otherwise.
  const discussionEnabled = useDiscussionEnabled();
  const opensDiscussion = !readOnly || discussionEnabled;
  const canSuggestRemoval =
    editable &&
    section.status !== 'proposed' &&
    section.pendingChange !== 'add';

  return (
    <Card
      onClick={openFromSurface}
      className={cn(
        'craft-card-interactive relative flex h-full cursor-pointer flex-col gap-3 p-3.5',
        !featured && 'min-h-[210px]',
        selected && 'border-foreground',
        (unofficial || section.pendingChange) && 'border-dashed',
      )}
    >
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <CardTitle className="min-w-0 flex-1 font-medium">
            <button
              type="button"
              className="text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              onClick={() => onOpen(section.sectionKey)}
            >
              {title}
            </button>
          </CardTitle>
          {featured && showStatus ? (
            <SpaceContextStatusChip status={section.status} />
          ) : null}
          <SpaceContextChangeBadge change={section.pendingChange} />
        </div>
        {!featured && showStatus ? (
          <SpaceContextStatusChip status={section.status} />
        ) : null}
        {canSuggestRemoval ? (
          <SuggestRemovalButton section={section} spaceSlug={spaceSlug} />
        ) : null}
      </div>
      <div className="flex-1">
        {empty ? (
          <p className="craft-meta">{t('card.emptyBody')}</p>
        ) : (
          <div
            className={cn(
              featured ? 'max-h-[28rem]' : 'max-h-44',
              'space-y-3.5 overflow-y-auto overscroll-contain',
              unofficial &&
                'border-l-2 border-dashed border-neutral-6 pl-3 text-neutral-11',
            )}
          >
            {lead ? (
              <p
                className={cn(
                  'text-2 leading-relaxed',
                  unofficial ? 'text-neutral-11' : 'text-foreground',
                  featured && 'max-w-3xl',
                )}
              >
                <InlineText source={lead} />
              </p>
            ) : null}
            {rest ? (
              <div className="border-t border-border/70 pt-3.5">
                <MemoryProse
                  source={rest}
                  className={cn(
                    'text-2 leading-relaxed',
                    unofficial ? 'text-neutral-11' : 'text-foreground',
                  )}
                />
              </div>
            ) : null}
          </div>
        )}
      </div>
      {notice ? <p className="craft-meta">{notice}</p> : null}
      <div className="space-y-2 border-t border-border/70 pt-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="craft-meta min-w-0 truncate">
            {section.status === 'proposed' ? (
              <ProposedFooterMeta section={section} spaceSlug={spaceSlug} />
            ) : section.status === 'draft' ? (
              <DraftFooterMeta section={section} />
            ) : null}
          </div>
          <button
            type="button"
            className={linkClassName}
            onClick={() => onOpen(section.sectionKey)}
          >
            {opensDiscussion
              ? t('card.openDiscussion')
              : t('card.read', { section: title })}
            <span aria-hidden>→</span>
          </button>
        </div>
        {proposalHref || (draftHidden && onShowDraft) ? (
          <div className="flex flex-wrap items-center gap-4">
            {draftHidden && onShowDraft ? (
              <button
                type="button"
                className={linkClassName}
                onClick={() => onShowDraft(section.sectionKey)}
              >
                {t('chat.showDraft')}
              </button>
            ) : null}
            {proposalHref ? (
              <Link
                href={proposalHref}
                scroll={false}
                className={linkClassName}
              >
                {t('card.viewProposal')}
                <span aria-hidden>→</span>
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function SuggestRemovalButton({
  section,
  spaceSlug,
}: {
  section: SpaceContextSectionRecord;
  spaceSlug: string;
}) {
  const t = useTranslations('SpaceContext');
  const { getAccessToken } = useAuthentication();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const suggested = section.pendingChange === 'remove';
  const label = suggested
    ? t('reader.cancelRemoval')
    : t('reader.suggestRemoval');
  const errorLabel = t('error.change');

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await setSpaceContextRemovalSuggestedRequest({
        spaceSlug,
        sectionKey: section.sectionKey,
        suggested: !suggested,
        getAccessToken,
      });
      await revalidateSpaceContext(spaceSlug);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className={cn(
        'inline-flex size-7 shrink-0 items-center justify-center border border-transparent bg-transparent text-neutral-11 hover:border-foreground/25 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50',
        failed && 'border-error-8 text-error-11',
      )}
      aria-label={failed ? errorLabel : t('reader.suggestRemoval')}
      title={failed ? errorLabel : label}
      aria-pressed={suggested}
      data-compass-failed={failed ? '' : undefined}
      disabled={busy}
      onClick={() => void toggle()}
    >
      {suggested ? (
        <Undo2 className="size-3.5" aria-hidden />
      ) : (
        <Trash2 className="size-3.5" aria-hidden />
      )}
    </button>
  );
}

/** One line about a suggested addition or removal of the section. */
export function sectionNotice(
  section: SpaceContextSectionRecord,
  t: SpaceContextT,
): string | null {
  if (section.pendingChange === 'remove') return t('notice.removal');
  if (section.pendingChange === 'add') return t('notice.addition');
  return null;
}

function FooterParts({ parts }: { parts: ReactNode[] }) {
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? ' · ' : null}
          {part}
        </Fragment>
      ))}
    </>
  );
}

function DraftFooterMeta({ section }: { section: SpaceContextSectionRecord }) {
  const t = useTranslations('SpaceContext');
  const format = useFormatter();
  const parts: ReactNode[] = [t('status.draft')];
  if (section.lastEditorName) {
    parts.push(section.lastEditorName);
  } else if (section.contributorCount > 0) {
    parts.push(t('card.contributors', { count: section.contributorCount }));
  }
  const updatedAt = new Date(section.updatedAt);
  if (!Number.isNaN(updatedAt.getTime())) {
    parts.push(
      t('card.edited', {
        when: format.relativeTime(updatedAt, new Date()),
      }),
    );
  }
  return <FooterParts parts={parts} />;
}

function ProposedFooterMeta({
  section,
  spaceSlug,
}: {
  section: SpaceContextSectionRecord;
  spaceSlug: string;
}) {
  const t = useTranslations('SpaceContext');
  const { proposalDetails } = useProposalDetailsWeb3Rpc({
    proposalId: section.proposalWeb3Id,
  });
  const settled = Boolean(
    proposalDetails?.executed || proposalDetails?.expired,
  );

  // The footer already reads the latest block, so it says "Voting closed" the
  // moment the proposal passes. Ask the server to ratify then, instead of
  // waiting for the overview poll. A few tries cover a node that lags the tx.
  useEffect(() => {
    if (!settled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = (n: number) => {
      if (cancelled) return;
      void revalidateSpaceContext(spaceSlug);
      if (n + 1 < 4) timer = setTimeout(() => attempt(n + 1), 2_000);
    };
    attempt(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [settled, spaceSlug]);

  const parts: ReactNode[] = [t('status.onVoting')];

  if (!proposalDetails) {
    parts.push(section.proposalTitle ?? t('card.proposalFallback'));
    return <FooterParts parts={parts} />;
  }

  const remaining = proposalDetails.endTime.getTime() - Date.now();
  if (remaining <= 0 || proposalDetails.executed || proposalDetails.expired) {
    parts.push(t('card.votingClosed'));
  } else if (remaining >= DAY_MS) {
    parts.push(t('card.daysLeft', { count: Math.ceil(remaining / DAY_MS) }));
  } else {
    parts.push(
      t('card.hoursLeft', {
        count: Math.max(1, Math.ceil(remaining / HOUR_MS)),
      }),
    );
  }
  return <FooterParts parts={parts} />;
}
