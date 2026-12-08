'use client';

import {
  CATEGORY_GROUPS,
  getCategoryGroupLabel,
  isSpaceArchived,
  resolveSpaceMapPin,
  sortSpacesByOrder,
  spaceMatchesCategoryGroups,
  splitTokensByNetworkSpaces,
  type CategoryGroupId,
  type NetworkGrowth,
  type Space,
  type SpaceOrder,
} from '@hypha-platform/core/network-directory';
import { NetworkAddLocationButton } from '../../network-map/components/network-add-location-button';
import { NetworkControlStrip } from '../../network-map/components/network-control-strip';
import { NetworkGlobeMap } from '../../network-map/components/network-globe-map';
import {
  NetworkMapViewToggle,
  type NetworkMapView,
} from '../../network-map/components/network-map-view-toggle';
import { loadLandGeo } from '../../network-map/lib/load-land-geo';
import { NETWORK_RIGHT_PANEL_CLASS } from '../../network-exchange/network-panel-class';
import { NetworkSectionHeader } from '../../network-exchange/network-section-header';
import { useHumanChatPanel } from '../../common/human-chat-panel-context';
import { CreateSpaceButton } from './create-space-button';
import { NetworkSidePanel } from './network-side-panel';
import { NetworkCensus } from './network-census';
import { NetworkLoadingGrid } from './network-loading-grid';
import { SpaceCardList } from './space-card-list';
import { SpaceSearch } from './space-search';
import { SpaceOrderCombobox } from './space-order-combobox';
import { spaceToolbarPrimaryButtonClassName } from './space-toolbar-styles';
import { Locale } from '@hypha-platform/i18n';
import { useTranslations } from 'next-intl';
import { Text } from '@radix-ui/themes';
import { Container, Heading, Skeleton } from '@hypha-platform/ui';
import React from 'react';
import { cn } from '@hypha-platform/ui-utils';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuthentication } from '@hypha-platform/authentication';
import { useFilterSpacesListWithDiscoverability } from '../hooks/use-spaces-discoverability-batch';
import { readClientSearchParams } from '../read-client-search-params';
import {
  applyDirectoryCensus,
  useDeferredDirectoryCensus,
} from './use-deferred-directory-census';
import { useDeferredMapPins } from './use-deferred-map-pins';

interface ExploreSpacesProps {
  lang: Locale;
  query?: string;
  spaces: Space[];
  categoryGroups?: CategoryGroupId[];
  order?: SpaceOrder;
  uniqueCategoryGroups: CategoryGroupId[];
  enableNetworkMap?: boolean;
  networkGrowth?: NetworkGrowth | null;
  /**
   * Display-only pins already resolved before paint. Later creator and
   * member places arrive from `useDeferredMapPins` and are not written
   * onto the space.
   */
  creatorMapPins?: Readonly<
    Record<number, { latitude: number; longitude: number }>
  >;
  spaceCapitals?: Record<string, { seeks: string[]; offers: string[] }>;
}

function toLowerHex<A extends `0x${string}`>(a: A): Lowercase<A> {
  return a.toLowerCase() as Lowercase<A>;
}

const CountValue = ({
  value,
  isLoading,
  width = 24,
}: {
  value: number;
  isLoading?: boolean;
  width?: number;
}) => {
  if (isLoading) {
    return (
      <Skeleton
        loading
        width={width}
        height={16}
        className="inline-block align-middle"
      />
    );
  }
  return <>{value}</>;
};

function countUniqueMemberAddresses(spaces: Space[]): number {
  const personIds = new Set<number>();
  let sawPersonIds = false;
  for (const space of spaces) {
    if (!space.memberPersonIds) continue;
    sawPersonIds = true;
    for (const personId of space.memberPersonIds) {
      personIds.add(personId);
    }
  }
  if (sawPersonIds) return personIds.size;

  const acc = new Set<Lowercase<`0x${string}`>>();
  for (const space of spaces) {
    if (!space.memberAddresses) continue;
    for (const address of space.memberAddresses) {
      acc.add(toLowerHex(address));
    }
  }
  return acc.size;
}

function countAgreements(spaces: Space[]): number {
  return spaces.reduce(
    (accumulator, { documentCount }) => accumulator + (documentCount ?? 0),
    0,
  );
}

const CategoryLabel = ({
  selectedSpaces,
  categoryGroups,
  allLabel,
  className,
  isLoading,
}: {
  selectedSpaces: Space[];
  categoryGroups?: CategoryGroupId[];
  allLabel: string;
  className?: string | undefined;
  isLoading?: boolean;
}) => {
  return (
    <Text className={cn('text-4 text-left', className)}>
      {categoryGroups && categoryGroups.length > 0 ? (
        <Text className="text-4 text-left">
          {categoryGroups.map((groupId, index) => (
            <Text key={`cat-title-${groupId}`} className="text-4 ml-1">
              {index !== 0 && ' | '}
              {getCategoryGroupLabel(groupId)}
            </Text>
          ))}{' '}
          <Text className="text-4 ml-1 mr-1">|</Text>
          <CountValue
            value={selectedSpaces?.length ?? 0}
            isLoading={isLoading}
          />
        </Text>
      ) : (
        <Text className="text-4 text-left">
          <Text className="text-4 ml-1 capitalize">{allLabel}</Text>
          <Text className="text-4 ml-1 mr-1">|</Text>
          <CountValue
            value={selectedSpaces?.length ?? 0}
            isLoading={isLoading}
          />
        </Text>
      )}
    </Text>
  );
};

type DirectoryMemory = {
  selected: Space[];
  privateSpaces: Space[];
};

let directoryMemory: DirectoryMemory | null = null;

function readDirectoryMemory() {
  return directoryMemory;
}

function writeDirectoryMemory(next: DirectoryMemory) {
  directoryMemory = next;
}

export function ExploreSpaces({
  lang,
  query,
  spaces,
  categoryGroups,
  order,
  uniqueCategoryGroups,
  enableNetworkMap = false,
  networkGrowth = null,
  creatorMapPins,
  spaceCapitals,
}: ExploreSpacesProps) {
  const t = useTranslations('Network');
  const { open: chatOpen } = useHumanChatPanel();

  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { replace } = useRouter();

  React.useEffect(() => {
    if (enableNetworkMap) {
      void loadLandGeo();
    }
  }, [enableNetworkMap]);

  const { byWeb3Id: directoryCensus, settled: censusSettled } =
    useDeferredDirectoryCensus(spaces);
  const directorySpaces = React.useMemo(
    () =>
      spaces.map((space) =>
        applyDirectoryCensus(
          space,
          typeof space.web3SpaceId === 'number'
            ? directoryCensus[space.web3SpaceId]
            : undefined,
        ),
      ),
    [directoryCensus, spaces],
  );
  const deferredMapPins = useDeferredMapPins(directorySpaces, enableNetworkMap);
  const resolvedMapPins = React.useMemo(
    () => ({ ...creatorMapPins, ...deferredMapPins }),
    [creatorMapPins, deferredMapPins],
  );

  const nonArchivedSpaces = React.useMemo(
    () => directorySpaces.filter((space) => !isSpaceArchived(space)),
    [directorySpaces],
  );

  const listedSpaces = React.useMemo(
    () =>
      categoryGroups && categoryGroups.length > 0
        ? nonArchivedSpaces.filter((space) =>
            spaceMatchesCategoryGroups(space.categories, categoryGroups),
          )
        : nonArchivedSpaces,
    [nonArchivedSpaces, categoryGroups],
  );

  const {
    filteredSpaces: liveSelected,
    privateSpaces: livePrivate,
    isLoading: isFilterLoading,
  } = useFilterSpacesListWithDiscoverability({
    spaces: listedSpaces,
    useGeneralState: true,
    excludeSpaceLevelFromNetwork: true,
  });

  // The first open waits for the on-chain filter, which starts as every space
  // and shrinks. A later open keeps the last settled list and lets the new
  // filter replace it, instead of covering the directory with a skeleton.
  const [hasSettledFilter, setHasSettledFilter] = React.useState(false);
  const [recall, setRecall] = React.useState(false);
  React.useLayoutEffect(() => {
    if (readDirectoryMemory()) setRecall(true);
  }, []);
  React.useEffect(() => {
    if (!isFilterLoading) {
      setHasSettledFilter(true);
      writeDirectoryMemory({
        selected: liveSelected,
        privateSpaces: livePrivate,
      });
    }
  }, [isFilterLoading, liveSelected, livePrivate]);
  const remembered = recall && !hasSettledFilter ? readDirectoryMemory() : null;
  const selectedSpaces = remembered?.selected ?? liveSelected;
  const privateSpaces = remembered?.privateSpaces ?? livePrivate;
  const showSpacesSkeleton = !hasSettledFilter && remembered == null;

  const agreementCount = React.useMemo(
    () => countAgreements(selectedSpaces),
    [selectedSpaces],
  );
  const privateAgreementCount = React.useMemo(
    () => countAgreements(privateSpaces),
    [privateSpaces],
  );

  const memberCount = React.useMemo(
    () => countUniqueMemberAddresses(selectedSpaces),
    [selectedSpaces],
  );
  const privateMemberCount = React.useMemo(
    () => countUniqueMemberAddresses(privateSpaces),
    [privateSpaces],
  );

  const tokenCensus = React.useMemo(() => {
    if (!networkGrowth) return null;
    const onNetwork = new Set(selectedSpaces.map((space) => space.id));
    const offNetwork = new Set(privateSpaces.map((space) => space.id));
    const splitCounts = splitTokensByNetworkSpaces(
      networkGrowth.tokens.bySpace,
      onNetwork,
      offNetwork,
    );
    return {
      total: networkGrowth.tokens.total,
      publicCount: splitCounts.publicCount,
      privateCount: splitCounts.privateCount,
    };
  }, [networkGrowth, selectedSpaces, privateSpaces]);

  const tags = React.useMemo(
    () =>
      CATEGORY_GROUPS.filter((group) =>
        uniqueCategoryGroups.includes(group.id),
      ).sort((a, b) => (a.label > b.label ? 1 : -1)),
    [uniqueCategoryGroups],
  );

  const setCategoryGroups = React.useCallback(
    (nextCategoryGroups: CategoryGroupId[]) => {
      const params = readClientSearchParams(searchParams);
      if (nextCategoryGroups.length > 0) {
        params.set('category', nextCategoryGroups.join(','));
      } else {
        params.delete('category');
      }
      replace(`${pathname}?${params.toString()}`);
    },
    [searchParams, pathname, replace],
  );

  const viewFromUrl = (params: URLSearchParams): NetworkMapView => {
    const view = params.get('view');
    if (view === 'list' || view === 'map') {
      return view;
    }
    return 'overview';
  };

  const [view, setViewState] = React.useState<NetworkMapView>(() =>
    enableNetworkMap ? viewFromUrl(searchParams) : 'list',
  );

  React.useEffect(() => {
    if (!enableNetworkMap) {
      return;
    }

    const onPopState = () => {
      setViewState(viewFromUrl(new URLSearchParams(window.location.search)));
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [enableNetworkMap]);

  const setView = React.useCallback(
    (nextView: NetworkMapView) => {
      setViewState(nextView);

      const params = new URLSearchParams(window.location.search);
      if (nextView === 'overview') {
        params.delete('view');
      } else {
        params.set('view', nextView);
      }
      const queryString = params.toString();
      window.history.replaceState(
        window.history.state,
        '',
        `${pathname}${queryString ? `?${queryString}` : ''}`,
      );
    },
    [pathname],
  );

  const sortedSpaces = React.useMemo(() => {
    const rank = order ?? 'mostmembers';
    // Member and agreement order waits until the census finishes, so cards
    // do not jump to the top as each batch arrives.
    if (!censusSettled && rank !== 'mostrecent') return selectedSpaces;
    return sortSpacesByOrder(selectedSpaces, rank);
  }, [censusSettled, order, selectedSpaces]);

  const mapSpaces = React.useMemo(
    () =>
      selectedSpaces.flatMap((space) => {
        const pin = resolveSpaceMapPin({
          spaceId: space.id,
          latitude: space.latitude,
          longitude: space.longitude,
          creatorCoordinates: resolvedMapPins[space.id] ?? null,
        });
        // Only real places: the space, then its creator, then another member.
        // No hashed / random scatter — empty locations stay off the map.
        if (!pin) return [];
        if (pin.source === 'space') return [space];
        return [
          {
            ...space,
            latitude: pin.latitude,
            longitude: pin.longitude,
          },
        ];
      }),
    [resolvedMapPins, selectedSpaces],
  );

  const cardGridClassName = 'sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4';
  const spacesListContent = showSpacesSkeleton ? (
    <NetworkLoadingGrid count={12} cardGridClassName={cardGridClassName} />
  ) : (
    <SpaceCardList
      lang={lang}
      spaces={sortedSpaces}
      pageSize={12}
      cardGridClassName={cardGridClassName}
    />
  );

  const { isAuthenticated } = useAuthentication();
  const [selectedSpaceId, setSelectedSpaceId] = React.useState<number | null>(
    null,
  );
  const selectedSpace = React.useMemo(
    () => directorySpaces.find((space) => space.id === selectedSpaceId) ?? null,
    [directorySpaces, selectedSpaceId],
  );
  const renderMapToolbar = React.useCallback(
    () => (
      <NetworkControlStrip
        viewToggle={
          <NetworkMapViewToggle
            value={view}
            onChange={setView}
            className="w-fit max-w-full shrink-0"
          />
        }
        trailing={
          view === 'map' || view === 'overview' ? (
            <NetworkAddLocationButton
              lang={lang}
              spaces={directorySpaces}
              isAuthenticated={isAuthenticated}
              className="!h-8 !min-h-8 gap-1.5 !px-2.5 !text-xs !leading-none font-medium shadow-none"
            />
          ) : null
        }
      />
    ),
    [lang, directorySpaces, isAuthenticated, view, setView],
  );

  const categoryFilters =
    tags.length === 0 ? null : (
      <div
        className="flex flex-wrap justify-center gap-2"
        role="group"
        aria-label={t('all')}
      >
        {tags.map((tag) => {
          const isSelected = categoryGroups?.includes(tag.id) ?? false;
          return (
            <button
              key={tag.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setCategoryGroups(isSelected ? [] : [tag.id])}
              className={cn(
                'shrink-0 border px-2.5 py-1 text-1',
                isSelected
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-background text-neutral-11',
              )}
            >
              {tag.label}
            </button>
          );
        })}
      </div>
    );

  const showSortControl =
    !enableNetworkMap || view === 'list' || view === 'overview';
  const showMapStage = view === 'map' || view === 'overview';
  const showSpacesList = view === 'list' || view === 'overview';
  const pageTitle = (
    <>
      <div className="xl:hidden">
        <NetworkSectionHeader
          eyebrow={t('manySpaces')}
          title={t('oneVibrantNetwork')}
        />
      </div>
      <Heading
        size="9"
        color="secondary"
        weight="medium"
        align="center"
        className="hidden flex-col xl:flex"
      >
        <span>{t('manySpaces')}</span>
        <span>{t('oneVibrantNetwork')}</span>
      </Heading>
    </>
  );

  const sharedControls = (
    <div className="flex flex-col gap-4">
      <div className="relative flex w-full min-w-0 flex-row items-center gap-3">
        <SpaceSearch value={query} className="min-w-0 flex-1" />
        <CreateSpaceButton
          lang={lang}
          isAuthenticated={isAuthenticated}
          className="min-w-0 shrink-0"
          buttonClassName={spaceToolbarPrimaryButtonClassName}
        />
      </div>
      {categoryFilters}
    </div>
  );

  const listMetaRow = (
    <div className="mb-7 flex w-full flex-row items-center justify-between gap-2">
      <CategoryLabel
        selectedSpaces={selectedSpaces}
        categoryGroups={categoryGroups}
        allLabel={t('all')}
        isLoading={showSpacesSkeleton}
      />
      {showSortControl ? <SpaceOrderCombobox order={order} /> : null}
    </div>
  );

  const networkCensus = enableNetworkMap ? (
    <NetworkCensus
      lang={lang}
      isLoading={showSpacesSkeleton}
      figuresLoading={!censusSettled}
      spaces={{
        total: selectedSpaces.length + privateSpaces.length,
        publicCount: selectedSpaces.length,
        privateCount: privateSpaces.length,
      }}
      members={{
        total: memberCount + privateMemberCount,
        publicCount: memberCount,
        privateCount: privateMemberCount,
      }}
      agreements={{
        total: agreementCount + privateAgreementCount,
        publicCount: agreementCount,
        privateCount: privateAgreementCount,
      }}
      tokens={tokenCensus}
    />
  ) : null;

  const sidePanel =
    enableNetworkMap && selectedSpace ? (
      <NetworkSidePanel
        lang={lang}
        selectedSpace={selectedSpace}
        onClose={() => setSelectedSpaceId(null)}
        circles={nonArchivedSpaces.filter(
          (space) => space.parentId === selectedSpace.id,
        )}
        capitals={
          spaceCapitals?.[String(selectedSpace.id)] ?? {
            seeks: [],
            offers: [],
          }
        }
      />
    ) : null;

  const showSidePanel = Boolean(sidePanel) && !chatOpen;

  const mainColumn = (
    <>
      <div className="flex min-w-0 flex-col gap-4 xl:gap-9">
        {pageTitle}
        {sharedControls}
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {enableNetworkMap ? (
          <>
            {renderMapToolbar()}
            <div className="my-6">{networkCensus}</div>
            <NetworkGlobeMap
              lang={lang}
              spaces={mapSpaces}
              className={cn('w-full', showMapStage && 'mb-7')}
              isActive={showMapStage}
              showStage={showMapStage}
              isResolving={showSpacesSkeleton}
              alignProjection={view === 'overview' ? 'flat' : undefined}
              onSpaceSelect={(space) => setSelectedSpaceId(space.id)}
            />
            <div className={cn(!showSpacesList && 'hidden')}>
              {listMetaRow}
              {spacesListContent}
            </div>
          </>
        ) : (
          <>
            {listMetaRow}
            {spacesListContent}
          </>
        )}
      </div>
    </>
  );

  // Closed: same Container gutters as My Spaces. Open: shell insets so the
  // sticky right rail can sit flush with the needs / exchange layout.
  if (showSidePanel) {
    return (
      <div className="@container min-w-0 px-3 pt-2 pb-3 sm:px-4 sm:pt-3 sm:pb-4 lg:px-5 lg:pt-3 lg:pb-5">
        <div className="flex min-w-0 flex-col gap-4 @4xl:flex-row @4xl:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-4">{mainColumn}</div>
          <aside className={cn(NETWORK_RIGHT_PANEL_CLASS, '@4xl:!w-[320px]')}>
            {sidePanel}
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="@container min-w-0">
      <Container className="flex min-w-0 flex-col gap-4 pt-2 pb-3 sm:pt-3 sm:pb-4 lg:pt-3 lg:pb-5">
        {mainColumn}
      </Container>
    </div>
  );
}
