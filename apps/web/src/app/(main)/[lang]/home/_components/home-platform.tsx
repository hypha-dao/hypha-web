'use client';

import { useMemo } from 'react';
import { Globe } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import {
  memberHomeCallPhase,
  type MemberHomePlatformItem,
} from '@hypha-platform/core/member-home-feed';
import { getSignalPath, signalOneLiner } from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';

import {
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

export const ACROSS_THE_PLATFORM_ID = 'across-the-platform';

/** Platform rows carry an excerpt in the main column, so it starts with two. */
const PLATFORM_INITIAL = 2;

/** A public call opens the calendar of its space; a public signal, the signal. */
export function platformItemHref(lang: Locale, item: MemberHomePlatformItem) {
  return item.kind === 'signal'
    ? getSignalPath(lang, item.spaceSlug, item.slug)
    : `/${lang}/dho/${item.spaceSlug}/calendar`;
}

/**
 * A call or a signal from a space that is public on chain. The server only
 * sends those, so the row has nothing to hide: space, a tag that says what it
 * is, the title, and when it is or how much it was discussed.
 */
export function HomePlatformRow({
  item,
  lang,
  slot,
  now,
}: {
  item: MemberHomePlatformItem;
  lang: Locale;
  slot: HomeWidgetSlot;
  now: Date;
}) {
  const t = useTranslations('HomeFeed');
  const tCoherence = useTranslations('CoherenceTab');
  const format = useFormatter();
  const excerpt = useMemo(() => {
    if (slot !== 'main') return '';
    const text = item.description ?? '';
    return item.kind === 'signal'
      ? signalOneLiner(text)
      : text.replace(/\s+/g, ' ').trim();
  }, [item.description, item.kind, slot]);
  let detail: string | null = null;
  let live = false;
  if (item.kind === 'call') {
    const start = new Date(item.startsAt);
    live = memberHomeCallPhase(item, now) === 'live';
    detail = Number.isNaN(start.getTime())
      ? null
      : format.dateTime(
          start,
          item.allDay
            ? { weekday: 'short', day: 'numeric', month: 'short' }
            : {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              },
        );
  } else {
    const created = Date.parse(item.createdAt);
    detail = [
      Number.isFinite(created)
        ? format.relativeTime(new Date(created), { now, style: 'narrow' })
        : null,
      tCoherence('signalCommentsCount', { count: item.messages }),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return (
    <HomeRow
      slot={slot}
      href={platformItemHref(lang, item)}
      newTab
      testId="home-platform-row"
    >
      <HomeRowMeta>
        <HomeSpaceLine
          logo={item.spaceLogo}
          title={item.spaceTitle}
          size={20}
          textClassName="font-medium text-foreground"
        />
        <HomeTag>
          {item.kind === 'call' ? t('platformOpenCall') : t('platformSignal')}
        </HomeTag>
        {live ? (
          <span className="shrink-0 bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none text-primary-foreground">
            {t('liveNow')}
          </span>
        ) : null}
      </HomeRowMeta>
      <HomeRowTitle slot={slot}>{item.title}</HomeRowTitle>
      {excerpt ? (
        <span className="line-clamp-1 text-[13px] text-muted-foreground">
          {excerpt}
        </span>
      ) : null}
      {detail ? (
        <span className="text-[12px] text-muted-foreground">{detail}</span>
      ) : null}
    </HomeRow>
  );
}

/**
 * Across the platform: open calls and signals from public spaces the viewer
 * is not a member of. Only spaces that anyone may find and read reach this
 * list; the server decides that from the chain and leaves out the rest.
 */
export function HomePlatformWidget({
  lang,
  slot,
  items,
  failed,
  onRetry,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  items: MemberHomePlatformItem[];
  failed: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  const now = useNow({ updateInterval: 60_000 });
  const networkHref = `/${lang}/network`;
  return (
    <HomeWidget
      id={ACROSS_THE_PLATFORM_ID}
      widget="across-the-platform"
      slot={slot}
      icon={Globe}
      title={t('platformTitle', { count: items.length })}
      subtitle={t('platformSubtitle')}
      seeAllHref={networkHref}
      seeAllLabel={t('platformExplore')}
    >
      {failed ? (
        <HomeSectionError section={t('sectionPlatform')} onRetry={onRetry} />
      ) : items.length === 0 ? (
        <HomeWidgetEmpty
          testId="home-platform-empty"
          action={
            <HomeTextAction href={networkHref}>
              {t('platformExploreNetwork')}
            </HomeTextAction>
          }
        >
          {t('platformEmpty')}
        </HomeWidgetEmpty>
      ) : (
        <HomeLoadMoreList
          items={items}
          itemKey={(item) => item.id}
          label={t('platformList')}
          initial={PLATFORM_INITIAL}
          renderItem={(item) => (
            <HomePlatformRow item={item} lang={lang} slot={slot} now={now} />
          )}
        />
      )}
    </HomeWidget>
  );
}
