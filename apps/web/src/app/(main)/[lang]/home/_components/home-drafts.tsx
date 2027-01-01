'use client';

import { useMemo } from 'react';
import { Clock, FilePen } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import {
  getProposalDraftType,
  isProposalDraftTypeKey,
  type MyDraftItem,
} from '@hypha-platform/core/client';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import type { MemberHomeSpace } from '@hypha-platform/core/member-home-feed';
import type { Locale } from '@hypha-platform/i18n';

import {
  HomeLoadMoreList,
  HomeRow,
  HomeRowMeta,
  HomeRowTitle,
  HomeRowsSkeleton,
  HomeSectionError,
  HomeSpaceLine,
  HomeTag,
  HomeTextAction,
  HomeWidget,
  HomeWidgetEmpty,
} from './home-ui';
import { useHomeDrafts } from './use-home-drafts';

export const MY_DRAFTS_ID = 'my-drafts';

/**
 * A draft of the signed-in person: its space, what it is a draft of (a quest,
 * or the proposal type), when it was last edited, and its title. The whole
 * row is a link to the address the draft's own space opens it at
 * (`resumeUrl`): the create form of that quest or proposal type with the
 * draft loaded into it, where it is published. In a new tab, as every other
 * Home link row, so Home stays where it was.
 */
export function HomeDraftRow({
  draft,
  slot,
  logo,
  now,
}: {
  draft: MyDraftItem;
  slot: HomeWidgetSlot;
  /** The space's mark, when the person is a member of it. */
  logo: MemberHomeSpace['logo'] | null;
  now: Date;
}) {
  const t = useTranslations('HomeFeed');
  const tQuestDrafts = useTranslations('SpaceQuests.drafts');
  const tProposalDrafts = useTranslations('ProposalDrafts');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const format = useFormatter();
  const isQuest = draft.kind === 'quest';
  const tDrafts = isQuest ? tQuestDrafts : tProposalDrafts;
  const type = isQuest
    ? t('kindQuest')
    : isProposalDraftTypeKey(draft.proposalType)
    ? tAgreementFlow(getProposalDraftType(draft.proposalType).labelKey as never)
    : draft.proposalTypeLabel;
  const updated = Date.parse(draft.updatedAt);
  return (
    <HomeRow slot={slot} href={draft.resumeUrl} newTab testId="home-draft-row">
      <HomeRowMeta>
        <HomeSpaceLine
          logo={logo}
          title={draft.spaceName}
          size={20}
          textClassName="font-medium text-foreground"
        />
        {type ? (
          <HomeTag tone={isQuest ? 'quest' : 'neutral'}>{type}</HomeTag>
        ) : null}
        {Number.isFinite(updated) ? (
          <span
            className="inline-flex shrink-0 items-center gap-1"
            data-testid="home-draft-updated"
          >
            <Clock className="size-3" strokeWidth={1.5} aria-hidden />
            {tDrafts('edited', {
              when: format.relativeTime(new Date(updated), {
                now,
                style: 'narrow',
              }),
            })}
          </span>
        ) : null}
      </HomeRowMeta>
      <HomeRowTitle slot={slot}>
        {draft.title.trim() || tDrafts('untitled')}
      </HomeRowTitle>
    </HomeRow>
  );
}

/**
 * My drafts: the quest drafts and proposal drafts the signed-in person
 * started and has not published, most recently edited first. Each row opens
 * its draft in the create form it was saved from.
 *
 * Home's space filter goes with the request: the server lists the drafts of
 * the chosen spaces, so an older draft in a chosen space is not lost behind
 * newer ones elsewhere.
 *
 * It loads on its own, after Home, so drafts that fail or are slow never hold
 * back or break the other widgets.
 */
export function HomeDraftsWidget({
  lang,
  slot,
  spaces,
  chosenSpaces,
  onClearSpaces,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  /** The person's spaces, for the mark of each draft's space. */
  spaces: ReadonlyArray<Pick<MemberHomeSpace, 'slug' | 'logo'>>;
  /** Slugs chosen in Home's space filter. None: every space. */
  chosenSpaces: ReadonlySet<string>;
  onClearSpaces: () => void;
}) {
  const t = useTranslations('HomeFeed');
  const now = useNow({ updateInterval: 60_000 });
  const chosen = useMemo(() => [...chosenSpaces].sort(), [chosenSpaces]);
  const { drafts, isLoading, stale, error, refresh } = useHomeDrafts(
    lang,
    chosen,
  );
  const spaceFiltered = chosen.length > 0;
  // The server narrows to the chosen spaces. Until it answers a changed
  // filter, the list on hand is narrowed here, so no row of another space
  // shows under the filter.
  const items = useMemo(
    () =>
      spaceFiltered
        ? (drafts ?? []).filter((draft) => chosenSpaces.has(draft.spaceSlug))
        : drafts ?? [],
    [drafts, chosenSpaces, spaceFiltered],
  );
  // The list on hand has nothing for the new filter, and the server has not
  // said yet whether the chosen spaces have drafts: wait, do not say "none".
  const waiting = isLoading || (stale && items.length === 0);
  const logos = useMemo(
    () => new Map(spaces.map((space) => [space.slug, space.logo])),
    [spaces],
  );
  return (
    <HomeWidget
      id={MY_DRAFTS_ID}
      widget="my-drafts"
      slot={slot}
      title={
        drafts && !waiting
          ? t('myDraftsTitle', { count: items.length })
          : t('widgetDrafts')
      }
      icon={FilePen}
      subtitle={t('draftsSubtitle')}
    >
      {error ? (
        <HomeSectionError
          section={t('sectionDrafts')}
          onRetry={() => void refresh()}
        />
      ) : waiting ? (
        <div data-testid="home-drafts-loading" aria-busy="true">
          <HomeRowsSkeleton rowHeight={84} />
        </div>
      ) : items.length === 0 ? (
        <HomeWidgetEmpty
          testId="home-drafts-empty"
          action={
            spaceFiltered ? (
              <HomeTextAction onClick={onClearSpaces}>
                {t('clearFilter')}
              </HomeTextAction>
            ) : undefined
          }
        >
          {spaceFiltered ? t('draftsEmptyFiltered') : t('draftsEmpty')}
        </HomeWidgetEmpty>
      ) : (
        <HomeLoadMoreList
          items={items}
          itemKey={(draft) => draft.key}
          label={t('draftsList')}
          resetKey={chosen.join(',')}
          renderItem={(draft) => (
            <HomeDraftRow
              draft={draft}
              slot={slot}
              logo={logos.get(draft.spaceSlug) ?? null}
              now={now}
            />
          )}
        />
      )}
    </HomeWidget>
  );
}
