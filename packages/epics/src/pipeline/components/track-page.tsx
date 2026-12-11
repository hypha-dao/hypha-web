'use client';

import { PipelineUnavailable } from './pipeline-unavailable';
import React from 'react';
import Link from 'next/link';
import {
  filterDeals,
  findTrackName,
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
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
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

type TrackPageProps = {
  spaceSlug: string;
  swimlane: PipelineSwimlane;
  boardHref: string;
  useMembers: UseMembers;
  activeDealId?: number | null;
  onDealOpen?: (dealId: number) => void;
  /**
   * Display only: no new-deal controls, no saved views, no drag and drop, and
   * inert cards. Default off, so the main app is unchanged.
   */
  readOnly?: boolean;
};

export function TrackPage({
  spaceSlug,
  swimlane,
  boardHref,
  useMembers,
  activeDealId,
  onDealOpen,
  readOnly = false,
}: TrackPageProps) {
  const t = useTranslations('Pipeline');
  const [filters, setFilters] = React.useState<DealFilters>({ swimlane });
  const [newOpen, setNewOpen] = React.useState(false);
  const { deals, isLoading } = useDeals({ spaceSlug });
  const { moveDealToStatus } = useDealMutations(spaceSlug);
  const { countryFocus } = usePipelineSettings(spaceSlug);
  const { space } = useSpaceBySlug(spaceSlug);
  const spaceLeadImage = space?.leadImage ?? null;
  const {
    tracks,
    stages,
    probabilities,
    itemPlural,
    hasConfig,
    isRefused,
    isLoading: isConfigLoading,
    refresh: refreshConfig,
  } = usePipelineConfig(spaceSlug);
  const trackName = findTrackName(tracks, swimlane);
  const { collapsedLanes, toggleLane } = useCollapsedPipelineLanes(spaceSlug);

  React.useEffect(() => {
    setFilters((prev) => ({ ...prev, swimlane }));
  }, [swimlane]);

  const filtered = React.useMemo(
    () => filterDeals(deals, filters),
    [deals, filters],
  );
  const trackDeals = React.useMemo(
    () => deals.filter((deal) => deal.pipelineSwimlane === swimlane),
    [deals, swimlane],
  );

  const onMoveStatus = React.useCallback(
    async (dealId: number, status: PipelineStatus) => {
      const deal = deals.find((d) => d.id === dealId);
      if (!deal || deal.pipelineStatus === status) return;
      await moveDealToStatus(dealId, status);
    },
    [deals, moveDealToStatus],
  );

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link
            href={boardHref}
            className="text-1 text-accent-11 hover:underline"
          >
            ← {t('backToBoard')}
          </Link>
          <h1 className="craft-page-title text-6 font-medium">
            {t('trackTitle', { swimlane: trackName })}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void exportDealsToXlsx(
                filtered,
                `${spaceSlug}-${swimlane}-deals`,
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

      <FilterBar
        spaceSlug={spaceSlug}
        filters={filters}
        onChange={setFilters}
        useMembers={useMembers}
        countryFocus={countryFocus}
        lockedSwimlane={swimlane}
      />

      <PipelineSummary
        deals={filtered}
        tracks={tracks.filter((track) => track.slug === swimlane)}
        stages={stages}
        probabilities={probabilities}
        itemPlural={itemPlural}
      />

      {isLoading && deals.length === 0 ? (
        <div className="text-2 text-neutral-11">
          {t('loading', { items: itemPlural })}
        </div>
      ) : trackDeals.length === 0 ? (
        <PipelineEmpty
          items={itemPlural}
          onCreate={readOnly ? undefined : () => setNewOpen(true)}
        />
      ) : filtered.length === 0 ? (
        <p className="px-1 py-6 text-center text-2 text-muted-foreground">
          {t('empty.filtered')}
        </p>
      ) : (
        <PipelineLaneSection
          laneSlug={swimlane}
          title={trackName}
          count={filtered.length}
          collapsed={collapsedLanes.includes(swimlane)}
          onToggle={() => toggleLane(swimlane)}
        >
          <KanbanBoard
            deals={filtered}
            stages={stages}
            onDealClick={(deal) => onDealOpen?.(deal.id)}
            onMoveStatus={onMoveStatus}
            activeDealId={activeDealId}
            wide
            probabilities={probabilities}
            spaceLeadImage={spaceLeadImage}
            readOnly={readOnly}
          />
        </PipelineLaneSection>
      )}

      {readOnly ? null : (
        <>
          <DealCreateFab onClick={() => setNewOpen(true)} />
          <NewDealDialog
            spaceSlug={spaceSlug}
            useMembers={useMembers}
            open={newOpen}
            onOpenChange={setNewOpen}
            defaultSwimlane={swimlane}
          />
        </>
      )}
    </div>
  );
}
