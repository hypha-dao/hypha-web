'use client';

import {
  isSpaceScreenLabelLocale,
  moveVisibleOverviewSection,
  moveVisibleSpaceScreen,
  normalizeSpaceOverviewLayout,
  normalizeSpaceScreenLayout,
  resolveSpaceOverviewOrder,
  resolveSpaceScreenLabel,
  resolveSpaceScreenOrder,
  sanitizeSpaceOverviewHidden,
  sanitizeSpaceScreenHidden,
  sanitizeSpaceScreenLabels,
  setSpaceOverviewHidden,
  setSpaceScreenHidden,
  spaceScreenEditorKeys,
  type SpaceOverviewSectionKey,
  type SpaceScreenLabelMap,
  type SpaceScreenLayout,
  type SpaceScreenLayoutKey,
} from '@hypha-platform/core/space/screen-layout';
import { Button, Card, Input, Switch } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

type SpaceScreenLayoutFieldsProps = {
  order?: readonly string[] | null;
  hidden?: readonly string[] | null;
  labels?: SpaceScreenLabelMap | null;
  pipelineEnabled: boolean;
  showBanner?: boolean;
  overviewOrder?: readonly string[] | null;
  overviewHidden?: readonly string[] | null;
  energyEnabled: boolean;
  memoryEnabled: boolean;
  disabled?: boolean;
  /** Submits the space configuration form, which stores these names. */
  persistFormId?: string;
  onLayoutChange: (layout: SpaceScreenLayout) => void;
  onPipelineEnabledChange: (enabled: boolean) => void;
};

export function SpaceScreenLayoutFields({
  order,
  hidden,
  labels,
  pipelineEnabled,
  showBanner = true,
  overviewOrder,
  overviewHidden,
  energyEnabled,
  memoryEnabled,
  disabled = false,
  persistFormId,
  onLayoutChange,
  onPipelineEnabledChange,
}: SpaceScreenLayoutFieldsProps) {
  const tSpaces = useTranslations('Spaces');
  const tCommon = useTranslations('Common');
  const tCoherence = useTranslations('CoherenceTab');
  const locale = useLocale();
  const localeCode = isSpaceScreenLabelLocale(locale) ? locale : 'en';
  const [editing, setEditing] = useState<
    Partial<Record<SpaceScreenLayoutKey, string>>
  >({});
  const [overviewOpen, setOverviewOpen] = useState(true);

  const rows = spaceScreenEditorKeys({ order, energyEnabled, memoryEnabled });
  const hiddenSet = new Set(hidden ?? []);
  const overviewRows = resolveSpaceOverviewOrder(overviewOrder);
  const overviewHiddenSet = new Set(
    sanitizeSpaceOverviewHidden(overviewHidden),
  );
  const savedOverview = normalizeSpaceOverviewLayout({
    order: overviewOrder,
    hidden: overviewHidden,
  });

  const labelForOverview = (key: SpaceOverviewSectionKey): string => {
    switch (key) {
      case 'around':
        return tSpaces('overviewSectionAround');
      case 'ask':
        return tSpaces('overviewSectionAsk');
      case 'needs':
        return tSpaces('overviewSectionNeeds');
      case 'signals':
        return tSpaces('overviewSectionSignals');
      case 'quarter':
        return tSpaces('overviewSectionQuarter');
      case 'activity':
        return tSpaces('overviewSectionActivity');
      case 'calendar':
        return tSpaces('overviewSectionCalendar');
      case 'governance':
        return tSpaces('overviewSectionGovernance');
      case 'ecosystem':
        return tSpaces('overviewSectionEcosystem');
      case 'treasury':
        return tSpaces('overviewSectionTreasury');
      default:
        return key;
    }
  };

  const commit = (next: {
    order?: SpaceScreenLayout['order'];
    hidden?: SpaceScreenLayout['hidden'];
    showBanner?: boolean;
    overview?: SpaceScreenLayout['overview'];
    labels?: SpaceScreenLabelMap;
  }) => {
    onLayoutChange({
      order: next.order ?? resolveSpaceScreenOrder(order),
      hidden: next.hidden ?? sanitizeSpaceScreenHidden(hidden),
      showBanner: next.showBanner ?? showBanner,
      overview: next.overview ?? savedOverview,
      labels: next.labels ?? sanitizeSpaceScreenLabels(labels),
    });
  };

  const labelFor = (key: SpaceScreenLayoutKey): string => {
    switch (key) {
      case 'overview':
        return tCommon('overview');
      case 'energy':
        return tCommon('Energy');
      case 'context':
        return tCommon('context');
      case 'coherence':
        return tCommon('Signals');
      case 'calendar':
        return tCommon('Calendar');
      case 'quests':
        return tCommon('quests');
      case 'pipeline':
        return tCommon('Pipeline');
      case 'agreements':
        return tCommon('Agreements');
      case 'treasury':
        return tCommon('Treasury');
      case 'members':
        return tCommon('Members');
      case 'memory':
        return tCoherence('spaceMemory');
      default:
        return key;
    }
  };

  const nameFor = (key: SpaceScreenLayoutKey): string => {
    if (Object.prototype.hasOwnProperty.call(editing, key)) {
      return editing[key] ?? '';
    }
    return resolveSpaceScreenLabel(labels, key, localeCode, labelFor(key));
  };

  const writeLabel = (key: SpaceScreenLayoutKey, raw: string) => {
    const text = raw.slice(0, 48);
    setEditing((current) => ({ ...current, [key]: text }));
    const trimmed = text.trim();
    const next: SpaceScreenLabelMap = { ...(labels ?? {}) };
    if (!trimmed || trimmed === labelFor(key)) {
      delete next[key];
    } else {
      next[key] = { [localeCode]: trimmed };
    }
    commit({ labels: next });
  };

  const finishLabel = (key: SpaceScreenLayoutKey) => {
    setEditing((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const resetScreens = () => {
    setEditing({});
    onLayoutChange(normalizeSpaceScreenLayout({ overview: savedOverview }));
  };

  return (
    <Card className="flex flex-col">
      <div className="flex flex-col gap-1 p-6 pb-4">
        <p className="text-2 font-medium">{tSpaces('screensTitle')}</p>
        <p className="text-1 text-neutral-11">
          {tSpaces('screensDescription')}
        </p>
      </div>
      <div className="flex items-center gap-3 border-t border-neutral-6 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-2 font-medium">
            {tSpaces('screenBannerTitle')}
          </span>
          <span className="text-1 text-neutral-11">
            {tSpaces('screenBannerDescription')}
          </span>
        </div>
        <Switch
          checked={showBanner}
          disabled={disabled}
          aria-label={
            showBanner
              ? tSpaces('screenHide', { screen: tSpaces('screenBannerTitle') })
              : tSpaces('screenShow', { screen: tSpaces('screenBannerTitle') })
          }
          onCheckedChange={(next) => {
            commit({ showBanner: next });
          }}
        />
      </div>
      <ul aria-label={tSpaces('screensTitle')}>
        {rows.map((key, index) => {
          const fallback = labelFor(key);
          const label = nameFor(key).trim() || fallback;
          const isPipeline = key === 'pipeline';
          const shown = isPipeline || !hiddenSet.has(key);
          const checked = isPipeline ? pipelineEnabled : shown;
          const isOverview = key === 'overview';
          return (
            <li key={key} className="border-t border-neutral-6">
              <div className="flex items-center gap-3 px-4 py-3">
                <span className="w-6 shrink-0 text-right text-1 tabular-nums text-neutral-11">
                  {index + 1}
                </span>
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {isOverview ? (
                    <button
                      type="button"
                      className="flex size-5 shrink-0 items-center justify-center border border-border text-neutral-11 hover:bg-neutral-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      aria-expanded={overviewOpen}
                      aria-controls="space-overview-sections"
                      aria-label={
                        overviewOpen
                          ? tSpaces('overviewSectionsCollapse')
                          : tSpaces('overviewSectionsExpand')
                      }
                      onClick={() => setOverviewOpen((open) => !open)}
                    >
                      {overviewOpen ? (
                        <ChevronDown
                          className="size-3"
                          strokeWidth={1.5}
                          aria-hidden
                        />
                      ) : (
                        <ChevronRight
                          className="size-3"
                          strokeWidth={1.5}
                          aria-hidden
                        />
                      )}
                    </button>
                  ) : null}
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Input
                      value={nameFor(key)}
                      maxLength={48}
                      disabled={disabled}
                      placeholder={fallback}
                      aria-label={tSpaces('screensNamePlaceholder')}
                      rootClassName="min-h-0"
                      className="h-auto min-h-0 border-transparent bg-transparent px-0 py-0 shadow-none focus-visible:border-foreground"
                      onChange={(event) => writeLabel(key, event.target.value)}
                      onBlur={() => finishLabel(key)}
                    />
                    {isPipeline ? (
                      <span className="text-1 text-neutral-11">
                        {tSpaces('pipelineEnabledDescription')}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex shrink-0 border border-border">
                  <button
                    type="button"
                    className="flex size-5 items-center justify-center border-r border-border text-neutral-11 hover:bg-neutral-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
                    aria-label={tSpaces('screenMoveUp', { screen: label })}
                    disabled={disabled || index === 0}
                    onClick={() =>
                      commit({
                        order: moveVisibleSpaceScreen(order, rows, key, -1),
                      })
                    }
                  >
                    <ChevronUp
                      className="size-3"
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  </button>
                  <button
                    type="button"
                    className="flex size-5 items-center justify-center text-neutral-11 hover:bg-neutral-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
                    aria-label={tSpaces('screenMoveDown', { screen: label })}
                    disabled={disabled || index === rows.length - 1}
                    onClick={() =>
                      commit({
                        order: moveVisibleSpaceScreen(order, rows, key, 1),
                      })
                    }
                  >
                    <ChevronDown
                      className="size-3"
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  </button>
                </div>
                <Switch
                  checked={checked}
                  disabled={disabled}
                  aria-label={
                    checked
                      ? tSpaces('screenHide', { screen: label })
                      : tSpaces('screenShow', { screen: label })
                  }
                  onCheckedChange={(next) => {
                    if (isPipeline) {
                      onPipelineEnabledChange(next);
                      return;
                    }
                    commit({
                      hidden: setSpaceScreenHidden(hidden, key, !next),
                    });
                  }}
                />
              </div>
              {isOverview && overviewOpen ? (
                <ul
                  id="space-overview-sections"
                  aria-label={tSpaces('overviewSectionsTitle')}
                  className="border-t border-neutral-6 bg-neutral-2"
                >
                  <li className="px-4 py-3 pl-14">
                    <p className="text-1 text-neutral-11">
                      {tSpaces('overviewSectionsDescription')}
                    </p>
                  </li>
                  {overviewRows.map((sectionKey, sectionIndex) => {
                    const sectionLabel = labelForOverview(sectionKey);
                    const sectionShown = !overviewHiddenSet.has(sectionKey);
                    return (
                      <li
                        key={sectionKey}
                        className="flex items-center gap-3 border-t border-neutral-6 px-4 py-3 pl-14"
                      >
                        <span className="w-6 shrink-0 text-right text-1 tabular-nums text-neutral-11">
                          {sectionIndex + 1}
                        </span>
                        <span
                          className={cn(
                            'min-w-0 flex-1 text-2 font-medium',
                            !sectionShown && 'text-neutral-11',
                          )}
                        >
                          {sectionLabel}
                        </span>
                        <div className="flex shrink-0 border border-border">
                          <button
                            type="button"
                            className="flex size-5 items-center justify-center border-r border-border text-neutral-11 hover:bg-neutral-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
                            aria-label={tSpaces('screenMoveUp', {
                              screen: sectionLabel,
                            })}
                            disabled={disabled || sectionIndex === 0}
                            onClick={() =>
                              commit({
                                overview: {
                                  order: moveVisibleOverviewSection(
                                    overviewOrder,
                                    sectionKey,
                                    -1,
                                  ),
                                  hidden: savedOverview.hidden,
                                },
                              })
                            }
                          >
                            <ChevronUp
                              className="size-3"
                              strokeWidth={1.5}
                              aria-hidden
                            />
                          </button>
                          <button
                            type="button"
                            className="flex size-5 items-center justify-center text-neutral-11 hover:bg-neutral-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
                            aria-label={tSpaces('screenMoveDown', {
                              screen: sectionLabel,
                            })}
                            disabled={
                              disabled ||
                              sectionIndex === overviewRows.length - 1
                            }
                            onClick={() =>
                              commit({
                                overview: {
                                  order: moveVisibleOverviewSection(
                                    overviewOrder,
                                    sectionKey,
                                    1,
                                  ),
                                  hidden: savedOverview.hidden,
                                },
                              })
                            }
                          >
                            <ChevronDown
                              className="size-3"
                              strokeWidth={1.5}
                              aria-hidden
                            />
                          </button>
                        </div>
                        <Switch
                          checked={sectionShown}
                          disabled={disabled}
                          aria-label={
                            sectionShown
                              ? tSpaces('screenHide', { screen: sectionLabel })
                              : tSpaces('screenShow', { screen: sectionLabel })
                          }
                          onCheckedChange={(next) =>
                            commit({
                              overview: {
                                order: savedOverview.order,
                                hidden: setSpaceOverviewHidden(
                                  overviewHidden,
                                  sectionKey,
                                  !next,
                                ),
                              },
                            })
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap justify-end gap-2 border-t border-neutral-6 px-4 py-3">
        <Button
          type="button"
          variant="ghost"
          disabled={disabled}
          onClick={resetScreens}
        >
          {tSpaces('screensReset')}
        </Button>
        <Button type="submit" form={persistFormId} disabled={disabled}>
          {tSpaces('screensSave')}
        </Button>
      </div>
    </Card>
  );
}
