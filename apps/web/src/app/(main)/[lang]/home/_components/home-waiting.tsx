'use client';

import { useMemo, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import {
  memberHomeWaitingItems,
  type MemberHomeMention,
  type MemberHomeProposal,
  type MemberHomeWaitingFilter,
} from '@hypha-platform/core/member-home-feed';
import type { HomeMentionsStatus } from '@hypha-platform/epics/home-mentions';
import { useHumanChatPanel } from '@hypha-platform/epics/panel-context';
import type { Locale } from '@hypha-platform/i18n';

import { HomeProposalRow } from './home-proposals';
import {
  HomeFilterTabs,
  HomeLoadMoreList,
  HomeRow,
  HomeRowMeta,
  HomeRowTitle,
  HomeSectionError,
  HomeSpaceLine,
  HomeTag,
  HomeTextAction,
  HomeWidget,
  HomeWidgetEmpty,
} from './home-ui';

export const WAITING_ON_YOU_ID = 'waiting-on-you';

/**
 * A message that names the viewer and has no answer from them yet. The whole
 * row opens the chat drawer at that message; there is no Reply button.
 */
export function HomeMentionRow({
  mention,
  slot,
  selected,
  onOpen,
}: {
  mention: MemberHomeMention;
  slot: HomeWidgetSlot;
  selected: boolean;
  onOpen: (mention: MemberHomeMention) => void;
}) {
  const t = useTranslations('HomeFeed');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const sender = mention.senderName || t('mentionUnknownSender');
  const sent = Number.isFinite(mention.timestamp)
    ? format.relativeTime(new Date(mention.timestamp), {
        now,
        style: 'narrow',
      })
    : null;
  return (
    <HomeRow
      slot={slot}
      selected={selected}
      onClick={() => onOpen(mention)}
      label={t('openMention', { sender })}
      testId="home-mention-row"
    >
      <HomeRowMeta>
        {mention.spaceTitle ? (
          <HomeSpaceLine
            logo={mention.spaceLogo}
            title={mention.spaceTitle}
            size={20}
            textClassName="font-medium text-foreground"
          />
        ) : null}
        <HomeTag>{t('mentionTag')}</HomeTag>
        {sent ? <span>{sent}</span> : null}
        <span className="min-w-0 truncate">
          {mention.roomTitle
            ? t('mentionFromIn', { sender, room: mention.roomTitle })
            : sender}
        </span>
      </HomeRowMeta>
      <HomeRowTitle slot={slot}>
        {mention.text || t('mentionNoText')}
      </HomeRowTitle>
    </HomeRow>
  );
}

/**
 * Waiting on you: proposals to vote on and mentions to answer, and nothing
 * else. A proposal row opens the proposal modal; a mention row opens the chat
 * drawer at the message. When mentions cannot be read the proposals still
 * list, with a line that says so.
 */
export function HomeWaitingWidget({
  lang,
  slot,
  proposals,
  proposalsFailed,
  mentions,
  mentionsStatus,
  spaceFiltered,
  onClearSpaces,
  onRetry,
  onOpenProposal,
  onOpenMention,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  /** Unvoted proposals where the viewer can vote, in the chosen spaces. */
  proposals: MemberHomeProposal[];
  proposalsFailed: boolean;
  /** Unanswered mentions, in the chosen spaces. */
  mentions: MemberHomeMention[];
  mentionsStatus: HomeMentionsStatus;
  /** True while the space filter narrows the lists. */
  spaceFiltered: boolean;
  onClearSpaces: () => void;
  onRetry: () => void;
  onOpenProposal: (proposal: MemberHomeProposal) => void;
  /** Opens the chat drawer at the mention. False when it is gone. */
  onOpenMention: (mentionId: string) => boolean;
}) {
  const t = useTranslations('HomeFeed');
  const panel = useHumanChatPanel();
  const [filter, setFilter] = useState<MemberHomeWaitingFilter>('all');
  const [opened, setOpened] = useState<string | null>(null);
  const items = useMemo(
    () => memberHomeWaitingItems(proposals, mentions, filter),
    [proposals, mentions, filter],
  );
  const total = proposals.length + mentions.length;
  // Until mentions are read their number is not known: a 0 would be a claim.
  const mentionsKnown = mentionsStatus === 'ready';
  const mentionsLoading = mentionsStatus === 'loading';
  const showProposalsError = proposalsFailed && filter !== 'mentions';
  // The highlight lasts while the drawer shows that mention's room.
  const drawerRoomId =
    panel.open && panel.mode === 'coherence' ? panel.coherenceRoomId : null;
  const openMention = (mention: MemberHomeMention) => {
    if (onOpenMention(mention.id)) setOpened(mention.id);
  };

  const empty = () => {
    if (filter === 'mentions') {
      if (mentionsStatus === 'loading') return t('mentionsLoading');
      if (mentionsStatus === 'unavailable') return t('mentionsUnavailable');
      return spaceFiltered ? t('waitingEmptyFiltered') : t('mentionsEmpty');
    }
    if (spaceFiltered) return t('waitingEmptyFiltered');
    if (filter === 'proposals' || mentionsStatus !== 'ready') {
      return t('waitingProposalsEmpty');
    }
    return t('waitingEmpty');
  };

  return (
    <HomeWidget
      id={WAITING_ON_YOU_ID}
      widget="waiting-on-you"
      slot={slot}
      title={
        mentionsLoading
          ? t('waitingOnYou')
          : t('waitingOnYouTitle', { count: total })
      }
      subtitle={t('waitingSubtitle')}
      seeAllHref={`/${lang}/home/proposals`}
    >
      <HomeFilterTabs
        value={filter}
        onChange={setFilter}
        label={t('waitingFilterLabel')}
        testId="home-waiting-filter"
        tabs={[
          {
            key: 'all',
            label: t('filterAll'),
            count: mentionsLoading ? undefined : total,
          },
          {
            key: 'proposals',
            label: t('filterProposals'),
            count: proposals.length,
          },
          {
            key: 'mentions',
            label: t('filterMentions'),
            count: mentionsKnown ? mentions.length : undefined,
          },
        ]}
      />
      {showProposalsError ? (
        <HomeSectionError section={t('sectionProposals')} onRetry={onRetry} />
      ) : null}
      {items.length === 0 ? (
        showProposalsError ? null : (
          <HomeWidgetEmpty
            testId="home-nothing-waiting"
            action={
              spaceFiltered ? (
                <HomeTextAction onClick={onClearSpaces}>
                  {t('clearFilter')}
                </HomeTextAction>
              ) : undefined
            }
          >
            <span className="inline-flex items-center gap-2">
              {filter === 'all' &&
              !spaceFiltered &&
              mentionsStatus === 'ready' ? (
                <CircleCheck
                  className="size-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden
                />
              ) : null}
              {empty()}
            </span>
          </HomeWidgetEmpty>
        )
      ) : (
        <HomeLoadMoreList
          items={items}
          itemKey={(item) => item.key}
          label={t('waitingList')}
          resetKey={filter}
          pending={mentionsLoading && filter !== 'proposals'}
          renderItem={(item) =>
            item.kind === 'proposal' ? (
              <HomeProposalRow
                proposal={item.proposal}
                slot={slot}
                onOpen={onOpenProposal}
              />
            ) : (
              <HomeMentionRow
                mention={item.mention}
                slot={slot}
                selected={
                  opened === item.mention.id &&
                  drawerRoomId === item.mention.roomId
                }
                onOpen={openMention}
              />
            )
          }
        />
      )}
      {mentionsStatus === 'unavailable' && filter !== 'mentions' ? (
        <p
          className="text-[12px] text-muted-foreground"
          data-testid="home-mentions-unavailable"
        >
          {t('mentionsUnavailable')}
        </p>
      ) : null}
    </HomeWidget>
  );
}
