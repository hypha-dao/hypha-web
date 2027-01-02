'use client';

import {
  parseCapitalKeys,
  type Space,
  useJwt,
  useMe,
  useSpaceBySlug,
  useUpdateSpaceOrchestrator,
  normalizeSpaceScreenLayout,
} from '@hypha-platform/core/client';
import {
  SchemaCreateSpaceForm,
  ProposalOverlayShell,
  SpaceForm,
  SpaceThemeControl,
  type SpaceCapitalSelection,
  getNetworkMapReturnPath,
  isNetworkAddLocationReturn,
  getSignalWorkflowReturnPath,
  isSignalWorkflowConfigurationReturn,
  navigateToLastSpaceScreen,
  spaceConfigurationSlugMatches,
  spaceConfigurationSlugMismatchActive,
  useSpaceEnergy,
} from '@hypha-platform/epics';
import { useParams, usePathname, useSearchParams } from 'next/navigation';
import React from 'react';
import { LoadingBackdrop } from '@hypha-platform/ui';
import { Button } from '@hypha-platform/ui';
import { useRouter } from 'next/navigation';
import { Locale } from '@hypha-platform/i18n';
import { PATH_SELECT_SETTINGS_ACTION } from '@web/app/constants';
import { useTranslations } from 'next-intl';
import { mutate } from 'swr';
import { allSpacesKey, spaceBySlugKey } from '@hypha-platform/core/swr-keys';

type SpaceConfigurationClientProps = {
  enableNetworkMap: boolean;
  memoryEnabled: boolean;
};

function isSpaceRecord(value: unknown): value is Space {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof (value as { id: unknown }).id === 'number' &&
    'slug' in value &&
    typeof (value as { slug: unknown }).slug === 'string'
  );
}

async function refreshSpaceCaches({
  previousSlug,
  nextSlug,
  updatedSpace,
}: {
  previousSlug: string;
  nextSlug: string;
  updatedSpace: Space | null;
}) {
  // One entry when the slug did not change.
  const spaceKeys = [
    ...new Set<string>([
      spaceBySlugKey(previousSlug),
      spaceBySlugKey(nextSlug),
    ]),
  ];
  const listKeys = [
    // The list of all spaces, under the key its readers share.
    allSpacesKey(),
    `/api/v1/spaces?slugs=${nextSlug}&parentOnly=false`,
  ];
  const refreshKeys = [...spaceKeys, ...listKeys];

  const results = await Promise.allSettled([
    ...spaceKeys.map((key) =>
      updatedSpace
        ? mutate(key, updatedSpace, { revalidate: true })
        : mutate(key),
    ),
    ...listKeys.map((key) => mutate(key)),
  ]);

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(
        '[SpaceConfiguration] Failed to refresh space cache before navigation',
        { key: refreshKeys[index], error: result.reason },
      );
    }
  });
}

export function SpaceConfigurationClient({
  enableNetworkMap,
  memoryEnabled,
}: SpaceConfigurationClientProps) {
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const tCoherence = useTranslations('CoherenceTab');
  const { person } = useMe();
  const { id: spaceSlug, lang } = useParams<{ id: string; lang: Locale }>();
  const { space, isLoading: isLoadingSpace } = useSpaceBySlug(spaceSlug);
  const { data: spaceEnergy } = useSpaceEnergy(spaceSlug);
  const isEnergyCommunity = spaceEnergy?.enabled === true;
  const { jwt, isLoadingJwt } = useJwt();
  const router = useRouter();
  const {
    updateSpaceConfiguration,
    currentAction,
    isError,
    errors,
    isPending,
    progress,
    reset,
  } = useUpdateSpaceOrchestrator({ authToken: jwt });
  const searchParams = useSearchParams();
  const returnToNetworkMap = React.useMemo(
    () => isNetworkAddLocationReturn(searchParams),
    [searchParams],
  );
  const returnToSignals = React.useMemo(
    () => isSignalWorkflowConfigurationReturn(searchParams),
    [searchParams],
  );
  const [isRefreshingCaches, setIsRefreshingCaches] = React.useState(false);
  const [slugMismatch, setSlugMismatch] = React.useState(false);
  const [capitals, setCapitals] = React.useState<SpaceCapitalSelection>({
    seeks: [],
    offers: [],
  });

  React.useEffect(() => {
    if (!jwt || !spaceSlug) return;
    let cancelled = false;
    void (async () => {
      const response = await fetch(
        `/api/v1/network/space-capitals?spaceSlug=${encodeURIComponent(
          spaceSlug,
        )}`,
        { headers: { Authorization: `Bearer ${jwt}` } },
      );
      if (!response.ok || cancelled) return;
      const body = (await response.json()) as {
        seeks?: unknown;
        offers?: unknown;
      };
      if (cancelled) return;
      setCapitals({
        seeks: parseCapitalKeys(body.seeks),
        offers: parseCapitalKeys(body.offers),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [jwt, spaceSlug]);

  React.useEffect(() => {
    if (space && spaceConfigurationSlugMatches(space.slug, spaceSlug)) {
      setSlugMismatch(false);
    }
  }, [space, spaceSlug]);

  const slugMismatchActive = spaceConfigurationSlugMismatchActive(
    slugMismatch,
    space?.slug,
    spaceSlug,
  );
  const showError = isError || slugMismatchActive;
  const isBusy =
    isLoadingJwt ||
    isLoadingSpace ||
    isPending ||
    isRefreshingCaches ||
    showError;

  const pathname = usePathname();
  const closeUrl = React.useMemo(() => {
    const segment = '/space-configuration';
    if (pathname.endsWith(segment)) {
      return pathname.slice(0, -segment.length) || '/';
    }
    if (pathname.endsWith(`${segment}/`)) {
      return pathname.slice(0, -(segment.length + 1)) || '/';
    }
    if (pathname.includes(`${segment}/`)) {
      return pathname.replace(`${segment}/`, '/');
    }
    return pathname.replace(segment, '') || '/';
  }, [pathname]);

  const resolvedCloseUrl = React.useMemo(() => {
    if (returnToSignals) {
      return getSignalWorkflowReturnPath(
        lang as Locale,
        spaceSlug,
        searchParams,
      );
    }
    return closeUrl;
  }, [closeUrl, lang, returnToSignals, searchParams, spaceSlug]);

  const resolvedBackUrl = React.useMemo(() => {
    if (returnToSignals) {
      return getSignalWorkflowReturnPath(
        lang as Locale,
        spaceSlug,
        searchParams,
      );
    }
    return `${closeUrl}${PATH_SELECT_SETTINGS_ACTION}`;
  }, [closeUrl, lang, returnToSignals, searchParams, spaceSlug]);

  const resolvedBackLabel = returnToSignals
    ? tCoherence('backToCoherence')
    : tSpaces('backToSettings');

  const formValues = React.useMemo(():
    | Partial<SchemaCreateSpaceForm>
    | undefined => {
    if (!space) {
      return undefined;
    }

    const spaceFields = { ...space };
    // Saving a theme refreshes these. They are not form fields, and a new
    // value here would wipe unsaved settings.
    Reflect.deleteProperty(spaceFields, 'theme');
    Reflect.deleteProperty(spaceFields, 'createdAt');
    Reflect.deleteProperty(spaceFields, 'updatedAt');
    return {
      ...spaceFields,
      title: space.title || '',
      description: space.description || '',
      slug: space.slug || '',
      logoUrl: space.logoUrl || '',
      ecosystemLogoUrlLight: space.ecosystemLogoUrlLight ?? undefined,
      ecosystemLogoUrlDark: space.ecosystemLogoUrlDark ?? undefined,
      leadImage: space.leadImage || '',
      categories: space.categories || [],
      links: space.links || [],
      web3SpaceId: space.web3SpaceId || undefined,
      parentId: space.parentId || null,
      address: space.address || '',
      flags: space.flags ?? [],
      pipelineEnabled: space.pipelineEnabled ?? false,
      taskBoardEnabled: space.taskBoardEnabled ?? false,
      screenLayout: normalizeSpaceScreenLayout(space.screenLayout),
      latitude: space.latitude ?? null,
      longitude: space.longitude ?? null,
      locationLabel: space.locationLabel ?? null,
      locationSource: space.locationSource ?? null,
    };
  }, [space]);

  const formValuesRef = React.useRef(formValues);
  const formSignatureRef = React.useRef('');
  const formSignature = formValues ? JSON.stringify(formValues) : '';
  if (formSignature !== formSignatureRef.current) {
    formSignatureRef.current = formSignature;
    formValuesRef.current = formValues;
  }
  const stableFormValues = formValuesRef.current;

  const submitForm = React.useCallback(
    async (updatedSpace: SchemaCreateSpaceForm) => {
      if (!space) {
        return;
      }

      try {
        // PATCH is keyed by numeric id. Refuse if the loaded row is not the
        // space in the URL (stale SWR from a previous space).
        if (!spaceConfigurationSlugMatches(space.slug, spaceSlug)) {
          setSlugMismatch(true);
          return;
        }
        const willBeArchived =
          updatedSpace.flags?.includes('archived') ?? false;
        const normalizedUpdatedSpace = willBeArchived
          ? { ...updatedSpace, parentId: null }
          : updatedSpace;
        const nextSlug = normalizedUpdatedSpace.slug || space.slug;

        const result = await updateSpaceConfiguration({
          id: space.id,
          data: {
            ...normalizedUpdatedSpace,
            exchangeCapitals: capitals,
          },
        });

        setIsRefreshingCaches(true);
        const savedSpace = isSpaceRecord(result) ? result : null;
        await refreshSpaceCaches({
          previousSlug: spaceSlug,
          nextSlug,
          updatedSpace: savedSpace,
        });
        // Banner/logo in the DHO layout come from RSC props — refresh so they update live.
        router.refresh();

        if (returnToNetworkMap) {
          router.push(getNetworkMapReturnPath(lang as Locale));
          return;
        }
        if (returnToSignals) {
          router.push(
            getSignalWorkflowReturnPath(lang as Locale, nextSlug, searchParams),
          );
          return;
        }
        const fallbackPath =
          nextSlug === spaceSlug
            ? closeUrl
            : closeUrl.replace(`/dho/${spaceSlug}/`, `/dho/${nextSlug}/`);
        navigateToLastSpaceScreen({
          previousSlug: spaceSlug,
          nextSlug,
          fallbackPath,
          replace: (href) => router.replace(href),
        });
      } catch (e) {
        console.warn(e);
        setIsRefreshingCaches(false);
      }
    },
    [
      lang,
      returnToNetworkMap,
      returnToSignals,
      router,
      closeUrl,
      searchParams,
      space,
      spaceSlug,
      updateSpaceConfiguration,
      capitals,
    ],
  );

  return (
    <ProposalOverlayShell>
      <LoadingBackdrop
        fullHeight={true}
        progress={progress}
        isLoading={isBusy}
        message={
          showError ? (
            <div className="flex flex-col gap-3">
              <div>{tSpaces('errorOhSnap')}</div>
              {errors.length > 0 ? (
                <div className="text-sm text-neutral-10">
                  {errors.map((error, index) => (
                    <p key={index}>
                      {error instanceof Error ? error.message : String(error)}
                    </p>
                  ))}
                </div>
              ) : null}
              <Button
                onClick={() => {
                  setSlugMismatch(false);
                  reset();
                }}
              >
                {tSpaces('reset')}
              </Button>
            </div>
          ) : (
            <div>
              {isPending || isRefreshingCaches
                ? tAgreementFlow('spaceConfiguration.updating')
                : currentAction}
            </div>
          )
        }
      >
        {stableFormValues && space ? (
          <SpaceForm
            submitLabel={tAgreementFlow('spaceConfiguration.update')}
            submitLoadingLabel={tAgreementFlow('spaceConfiguration.updating')}
            isLoading={isBusy}
            closeUrl={resolvedCloseUrl}
            backUrl={resolvedBackUrl}
            backLabel={resolvedBackLabel}
            creator={{
              name: person?.name,
              surname: person?.surname,
            }}
            onSubmit={submitForm}
            slugIncorrectMessage={tSpaces('slugAlreadyExistsLong')}
            values={stableFormValues}
            label="configure"
            enableNetworkMap={enableNetworkMap}
            initialParentSpaceId={space.parentId ?? null}
            spaceId={space.id}
            spaceSlug={spaceSlug}
            capitals={capitals}
            onCapitalsChange={setCapitals}
            energyEnabled={isEnergyCommunity}
            memoryEnabled={memoryEnabled}
            belowBanner={
              <SpaceThemeControl
                spaceId={space.id}
                spaceSlug={spaceSlug}
                savedTheme={space.theme ?? null}
                energyEnabled={isEnergyCommunity}
                authToken={jwt}
              />
            }
          />
        ) : (
          <div aria-hidden="true" className="min-h-px" />
        )}
      </LoadingBackdrop>
    </ProposalOverlayShell>
  );
}
