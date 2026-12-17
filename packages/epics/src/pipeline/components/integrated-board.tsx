'use client';

import { PipelineUnavailable } from './pipeline-unavailable';
import React from 'react';
import Link from 'next/link';
import {
  filterDeals,
  findTrackName,
  resolveDefaultTrackSlug,
  useDealMutations,
  useDeals,
  usePipelineConfig,
  usePipelineSettings,
  useSpaceBySlug,
  type DealFilters,
  type PipelineStatus,
  type PipelineSwimlane,
} from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { isSpaceScreenLabelLocale } from '@hypha-platform/core/space/screen-layout';
import { useLocale, useTranslations } from 'next-intl';
import { Download, Plus } from 'lucide-react';
import { DealCreateFab } from './deal-create-fab';
import { FilterBar } from './filter-bar';
import { SavedViewsMenu } from './saved-views-menu';
import { PipelineSummary } from './pipeline-summary';
import { KanbanBoard } from './kanban-board';
import {
  PipelineLaneSection,
  useCollapsedPipelineLanes,
} from './pipeline-lane-section';
import { NewDealDialog } from './new-deal-dialog';
import { PipelineEmpty } from './pipeline-empty';
import { exportDealsToXlsx } from '../utils/export-deals';
import type { UseMembers } from '../../spaces';
import { useSpaceMenuLabel } from '../../common/use-named-space-screen';

type IntegratedBoardProps = {
  spaceSlug: string;
  lang: string;
  useMembers: UseMembers;
  activeDealId?: number | null;
  onDealOpen?: (dealId: number) => void;
  getTrackHref: (swimlane: PipelineSwimlane) => string;
  /**
   * Display only: no new-deal controls, no saved views, no drag and drop, and
   * inert cards. Default off, so the main app is unchanged.
   */
  readOnly?: boolean;
};

export function IntegratedBoard({
  spaceSlug,
  useMembers,
  activeDealId,
  onDealOpen,
  getTrackHref,
  readOnly = false,
}: IntegratedBoardProps) {
  const t = useTranslations('Pipeline');
  const locale = useLocale();
  const screenTitle = useSpaceMenuLabel(spaceSlug, 'pipeline');
  const { space } = useSpaceBySlug(spaceSlug);
  const [filters, setFilters] = React.useState<DealFilters>({});
  const [newOpen, setNewOpen] = React.useState(false);
  const [newSwimlane, setNewSwimlane] = React.useState<PipelineSwimlane>('');
  const { deals, isLoading } = useDeals({ spaceSlug });
  const { moveDealToStatus } = useDealMutations(spaceSlug);
  const { countryFocus } = usePipelineSettings(spaceSlug);
  const spaceLeadImage = space?.leadImage ?? null;
  const {
    pageTitle,
    itemPlural,
    tracks,
    stages,
    probabilities,
    error: configError,
    refresh: refreshConfig,
    isLoading: isConfigLoading,
    hasConfig,
    isRefused,
  } = usePipelineConfig(spaceSlug);
  const { collapsedLanes, toggleLane } = useCollapsedPipelineLanes(spaceSlug);
  const defaultTrack = resolveDefaultTrackSlug(tracks);
  const pipelineLabels = space?.screenLayout?.labels?.pipeline;
  const savedMenuLabel =
    pipelineLabels && isSpaceScreenLabelLocale(locale)
      ? pipelineLabels[locale]?.trim()
      : '';
  // A renamed menu wins. Otherwise keep the title saved in pipeline settings.
  const heading = savedMenuLabel
    ? screenTitle
    : pageTitle.trim() || screenTitle;

  const filtered = React.useMemo(
    () => filterDeals(deals, filters),
    [deals, filters],
  );

  const visibleTracks = React.useMemo(() => {
    if (!filters.swimlane) return tracks;
    const selected = Array.isArray(filters.swimlane)
      ? filters.swimlane
      : [filters.swimlane];
    return tracks.filter((track) => selected.includes(track.slug));
  }, [filters.swimlane, tracks]);

  const unmatchedDeals = React.useMemo(() => {
    if (isConfigLoading) return [];
    const known = new Set(tracks.map((track) => track.slug));
    return filtered.filter((deal) => !known.has(deal.pipelineSwimlane));
  }, [filtered, isConfigLoading, tracks]);

  const onMoveStatus = React.useCallback(
    async (dealId: number, status: PipelineStatus) => {
      const deal = deals.find((d) => d.id === dealId);
      if (!deal || deal.pipelineStatus === status) return;
      await moveDealToStatus(dealId, status);
    },
    [deals, moveDealToStatus],
  );

  // Read-only: only the Space's own config builds lanes, labels and links;
  // never the default fallback (wrong for a Space with custom tracks).
  if (readOnly && !hasConfig) {
    if (isConfigLoading) return null;
    return (
      <PipelineUnavailable
        refused={isRefused}
        onRetry={() => {
          void refreshConfig();
        }}
      />
    );
  }

  return (
    <div className="relative flex min-w-0 flex-col gap-4 pb-16">
      <header className="craft-page-header">
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <h1 className="craft-page-title text-6 font-medium">{heading}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void exportDealsToXlsx(
                  filtered,
                  `${spaceSlug}-deals`,
                  probabilities,
                );
              }}
            >
              <Download className="mr-1 size-3.5" />
              {t('exportXlsx')}
            </Button>
            {readOnly ? null : (
              <SavedViewsMenu
                spaceSlug={spaceSlug}
                filters={filters}
                onApply={setFilters}
              />
            )}
          </div>
        </div>
      </header>

      <FilterBar
        spaceSlug={spaceSlug}
        filters={filters}
        onChange={setFilters}
        useMembers={useMembers}
        countryFocus={countryFocus}
      />

      <PipelineSummary
        deals={filtered}
        tracks={tracks}
        stages={stages}
        probabilities={probabilities}
        itemPlural={itemPlural}
      />

      {configError ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-6 bg-red-2 px-3 py-2 text-2 text-red-11"
          role="alert"
        >
          <span>{t('configLoadFailed')}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refreshConfig();
            }}
          >
            {t('retry')}
          </Button>
        </div>
      ) : null}

      {isLoading && deals.length === 0 ? (
        <div className="text-2 text-neutral-11">
          {t('loading', { items: itemPlural })}
        </div>
      ) : deals.length === 0 ? (
        <PipelineEmpty
          items={itemPlural}
          onCreate={
            readOnly
              ? undefined
              : () => {
                  setNewSwimlane(defaultTrack);
                  setNewOpen(true);
                }
          }
        />
      ) : filtered.length === 0 ? (
        <p className="px-1 py-6 text-center text-2 text-muted-foreground">
          {t('empty.filtered')}
        </p>
      ) : (
        <div className="flex min-w-0 flex-col">
          {visibleTracks.map((track) => {
            const laneDeals = filtered.filter(
              (d) => d.pipelineSwimlane === track.slug,
            );
            if (laneDeals.length === 0) return null;
            return (
              <PipelineLaneSection
                key={track.slug}
                laneSlug={track.slug}
                title={findTrackName(tracks, track.slug)}
                count={laneDeals.length}
                collapsed={collapsedLanes.includes(track.slug)}
                onToggle={() => toggleLane(track.slug)}
                actions={
                  <>
                    {readOnly ? null : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setNewSwimlane(track.slug);
                          setNewOpen(true);
                        }}
                      >
                        <Plus className="size-3.5" />
                      </Button>
                    )}
                    <Link
                      href={getTrackHref(track.slug)}
                      className="text-1 whitespace-nowrap text-accent-11 hover:underline"
                    >
                      {t('openTrack')}
                    </Link>
                  </>
                }
              >
                <KanbanBoard
                  deals={laneDeals}
                  stages={stages}
                  onDealClick={(deal) => onDealOpen?.(deal.id)}
                  onMoveStatus={onMoveStatus}
                  activeDealId={activeDealId}
                  probabilities={probabilities}
                  spaceLeadImage={spaceLeadImage}
                  readOnly={readOnly}
                />
              </PipelineLaneSection>
            );
          })}
          {unmatchedDeals.length > 0 ? (
            <PipelineLaneSection
              laneSlug="__unassigned"
              title={t('unassignedLane')}
              count={unmatchedDeals.length}
              collapsed={collapsedLanes.includes('__unassigned')}
              onToggle={() => toggleLane('__unassigned')}
            >
              <KanbanBoard
                deals={unmatchedDeals}
                stages={stages}
                onDealClick={(deal) => onDealOpen?.(deal.id)}
                onMoveStatus={onMoveStatus}
                activeDealId={activeDealId}
                probabilities={probabilities}
                spaceLeadImage={spaceLeadImage}
                readOnly={readOnly}
              />
            </PipelineLaneSection>
          ) : null}
        </div>
      )}

      {readOnly ? null : (
        <>
          <DealCreateFab
            onClick={() => {
              setNewSwimlane(defaultTrack);
              setNewOpen(true);
            }}
          />
          <NewDealDialog
            spaceSlug={spaceSlug}
            useMembers={useMembers}
            open={newOpen}
            onOpenChange={setNewOpen}
            defaultSwimlane={newSwimlane || defaultTrack}
          />
        </>
      )}
    </div>
  );
}
