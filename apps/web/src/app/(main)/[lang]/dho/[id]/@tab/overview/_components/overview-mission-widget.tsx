'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { officialSectionMarkdown } from '@hypha-platform/core/client';
import {
  SPACE_SECTION_NAV_ICONS,
  useSpaceContext,
} from '@hypha-platform/epics';
import { Button } from '@hypha-platform/ui';

import { useOverviewOpeningHold } from './overview-opening-hold';
import { firstTwoMarkdownParagraphs } from './overview-ops-helpers';
import {
  OverviewEmptyState,
  OverviewMissionCopy,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewSectionHeader,
  OverviewWidgetShell,
} from './overview-ops-chrome';

type OverviewMissionWidgetProps = {
  spaceSlug: string;
  home: string;
  title?: string;
  placement?: 'main' | 'rail';
};

export function OverviewMissionWidget({
  spaceSlug,
  home,
  title,
  placement = 'main',
}: OverviewMissionWidgetProps) {
  const t = useTranslations('OverviewOps');
  const {
    overview,
    isLoading: contextLoading,
    error: contextError,
  } = useSpaceContext(spaceSlug);

  const missionSection = overview?.sections.find(
    (section) => section.sectionKey === 'mission',
  );
  const missionText = missionSection
    ? officialSectionMarkdown(missionSection)?.trim() ?? ''
    : '';
  const { heading, body } = firstTwoMarkdownParagraphs(missionText);
  const MissionIcon = SPACE_SECTION_NAV_ICONS.context;
  useOverviewOpeningHold('overview-mission', contextLoading && !heading);

  return (
    <OverviewWidgetShell className="flex flex-col gap-3 p-4 sm:p-5">
      <OverviewSectionHeader
        icon={MissionIcon}
        title={title ?? t('missionLabel')}
        actions={
          <Button
            asChild
            variant="outline"
            size="sm"
            className="h-7 min-h-7 shrink-0 whitespace-nowrap px-2.5"
          >
            <Link href={`${home}/compass`}>
              {t('missionCheckCompass')}
              <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
            </Link>
          </Button>
        }
      />
      {contextLoading && !heading ? (
        <OverviewRowsSkeleton rows={2} />
      ) : contextError && !heading ? (
        <OverviewQuiet>{t('missionError')}</OverviewQuiet>
      ) : heading ? (
        <OverviewMissionCopy heading={heading} body={body} />
      ) : (
        <OverviewEmptyState
          framed={false}
          layout={placement === 'rail' ? 'stack' : 'split'}
          showIcon={false}
          title={t('missionEmptyTitle')}
          description={t('missionEmptyBody')}
          action={
            <Button asChild size="sm" className="h-7 min-h-7 px-2.5">
              <Link href={`${home}/compass`}>{t('missionEmptyCta')}</Link>
            </Button>
          }
        />
      )}
    </OverviewWidgetShell>
  );
}
