'use client';

import {
  CORE_CONTRIBUTORS_OVERVIEW_AFTER,
  defaultNewSpaceScreenLayout,
  isSpaceScreenLabelLocale,
  moveVisibleOverviewSection,
  moveVisibleSpaceScreen,
  normalizeSpaceOverviewLayout,
  showOverviewSectionAfter,
  resolveSpaceOverviewLabel,
  resolveSpaceScreenLabel,
  resolveSpaceScreenOrder,
  sanitizeSpaceNoun,
  sanitizeSpaceOverviewHiddenMobile,
  sanitizeSpaceScreenHidden,
  sanitizeSpaceScreenHiddenMobile,
  sanitizeSpaceScreenLabels,
  setSpaceOverviewHidden,
  setSpaceOverviewHiddenMobile,
  setSpaceOverviewRail,
  setSpaceScreenHidden,
  setSpaceScreenHiddenMobile,
  SPACE_NOUN_KINDS,
  spaceScreenEditorKeys,
  type SpaceNoun,
  type SpaceNounInput,
  type SpaceNounKind,
  type SpaceOverviewLabelMap,
  type SpaceOverviewSectionKey,
  type SpaceScreenLabelMap,
  type SpaceScreenLayout,
  type SpaceScreenLayoutKey,
} from '@hypha-platform/core/space/screen-layout';
import {
  Button,
  Input,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  Network,
  PanelRight,
  PenLine,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

/**
 * Phone silhouette that reads clearly at 16px: tall body, earpiece, home dot.
 * Lucide Smartphone is easy to miss as a generic rounded square.
 */
function MobilePhoneMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <rect
        x="7"
        y="2.5"
        width="10"
        height="19"
        rx="2.25"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M10 5h4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="12" cy="18.5" r="1.1" fill="currentColor" />
    </svg>
  );
}

/** Switch with a short hover tip (aria alone does not show on mouseover). */
function TipSwitch({
  checked,
  disabled,
  labelOn,
  labelOff,
  onCheckedChange,
}: {
  checked: boolean;
  disabled?: boolean;
  labelOn: string;
  labelOff: string;
  onCheckedChange: (checked: boolean) => void;
}) {
  const tip = checked ? labelOn : labelOff;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Switch
          checked={checked}
          disabled={disabled}
          aria-label={tip}
          title={tip}
          onCheckedChange={onCheckedChange}
        />
      </TooltipTrigger>
      <TooltipContent side="top">{tip}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Compact icon toggle that stays in the row even when the parent switch is
 * off (greyed). Active = ink; inactive = muted; unavailable = faint.
 */
function RowOptionIcon({
  parentOn,
  active,
  disabled,
  labelActive,
  labelInactive,
  labelUnavailable,
  onActiveChange,
  children,
}: {
  parentOn: boolean;
  active: boolean;
  disabled?: boolean;
  labelActive: string;
  labelInactive: string;
  labelUnavailable: string;
  onActiveChange: (active: boolean) => void;
  children: ReactNode;
}) {
  const interactive = parentOn && !disabled;
  const tip = !parentOn
    ? labelUnavailable
    : active
    ? labelActive
    : labelInactive;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          disabled={!interactive}
          aria-pressed={parentOn ? active : undefined}
          aria-label={tip}
          title={tip}
          className={cn(
            'inline-flex size-8 shrink-0 items-center justify-center rounded-chrome transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            !parentOn && 'cursor-not-allowed text-muted-foreground/40',
            parentOn &&
              active &&
              'text-foreground hover:bg-muted/50 disabled:opacity-50',
            parentOn &&
              !active &&
              'text-muted-foreground/55 hover:bg-muted/50 hover:text-muted-foreground disabled:opacity-50',
          )}
          onClick={() => {
            if (!interactive) return;
            onActiveChange(!active);
          }}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{tip}</TooltipContent>
    </Tooltip>
  );
}

const SPACE_NOUN_ICONS: Record<SpaceNounKind, LucideIcon> = {
  space: LayoutGrid,
  community: Users,
  organisation: Building2,
  ecosystem: Network,
  other: PenLine,
};

type SpaceScreenLayoutFieldsProps = {
  order?: readonly string[] | null;
  hidden?: readonly string[] | null;
  hiddenMobile?: readonly string[] | null;
  labels?: SpaceScreenLabelMap | null;
  noun?: SpaceNounInput | null;
  pipelineEnabled: boolean;
  taskBoardEnabled: boolean;
  showBanner?: boolean;
  showBannerMobile?: boolean;
  overviewOrder?: readonly string[] | null;
  overviewHidden?: readonly string[] | null;
  overviewRail?: readonly string[] | null;
  overviewHiddenMobile?: readonly string[] | null;
  overviewLabels?: SpaceOverviewLabelMap | null;
  energyEnabled: boolean;
  memoryEnabled: boolean;
  disabled?: boolean;
  /** Submits the space configuration form, which stores these names. */
  persistFormId?: string;
  onLayoutChange: (layout: SpaceScreenLayout) => void;
  onPipelineEnabledChange: (enabled: boolean) => void;
  onTaskBoardEnabledChange: (enabled: boolean) => void;
};

export function SpaceScreenLayoutFields({
  order,
  hidden,
  hiddenMobile,
  labels,
  noun,
  pipelineEnabled,
  taskBoardEnabled,
  showBanner = false,
  showBannerMobile = true,
  overviewOrder,
  overviewHidden,
  overviewRail,
  overviewHiddenMobile,
  overviewLabels,
  energyEnabled,
  memoryEnabled,
  disabled = false,
  persistFormId,
  onLayoutChange,
  onPipelineEnabledChange,
  onTaskBoardEnabledChange,
}: SpaceScreenLayoutFieldsProps) {
  const tSpaces = useTranslations('Spaces');
  const tCommon = useTranslations('Common');
  const tCoherence = useTranslations('CoherenceTab');
  const tNavigation = useTranslations('Navigation');
  const tSelectNavigation = useTranslations('SelectNavigationAction');
  const locale = useLocale();
  const localeCode = isSpaceScreenLabelLocale(locale) ? locale : 'en';
  const [editing, setEditing] = useState<
    Partial<Record<SpaceScreenLayoutKey, string>>
  >({});
  const [overviewEditing, setOverviewEditing] = useState<
    Partial<Record<SpaceOverviewSectionKey, string>>
  >({});
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [otherDraft, setOtherDraft] = useState<string | null>(null);

  const rows = spaceScreenEditorKeys({ order, energyEnabled, memoryEnabled });
  const hiddenSet = new Set(hidden ?? []);
  const hiddenMobileSet = new Set(
    sanitizeSpaceScreenHiddenMobile(hiddenMobile, hidden),
  );
  const savedOverview = normalizeSpaceOverviewLayout({
    order: overviewOrder,
    hidden: overviewHidden,
    rail: overviewRail,
    hiddenMobile: overviewHiddenMobile,
    labels: overviewLabels,
  });
  const overviewRows = savedOverview.order;
  const overviewHiddenSet = new Set(savedOverview.hidden);
  const overviewRailSet = new Set(savedOverview.rail);
  const overviewHiddenMobileSet = new Set(savedOverview.hiddenMobile);
  const savedNoun = sanitizeSpaceNoun(noun);

  const labelForOverview = (key: SpaceOverviewSectionKey): string => {
    switch (key) {
      case 'people':
        return tSpaces('overviewSectionPeople');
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
      case 'governance':
        return tSpaces('overviewSectionGovernance');
      case 'ecosystem':
        return tSpaces('overviewSectionEcosystem');
      case 'treasury':
        return tSpaces('overviewSectionTreasury');
      case 'token-holdings':
        return tSpaces('overviewSectionTokenHoldings');
      case 'mission':
        return tSpaces('overviewSectionMission');
      case 'stats':
        return tSpaces('overviewSectionStats');
      case 'upcoming-calls':
        return tSpaces('overviewSectionUpcomingCalls');
      case 'quests':
        return tSpaces('overviewSectionQuests');
      case 'top-signals':
        return tSpaces('overviewSectionTopSignals');
      case 'liquid-treasury':
        return tSpaces('overviewSectionLiquidTreasury');
      case 'core-contributors':
        return tSpaces('overviewSectionCoreContributors');
      default:
        return key;
    }
  };

  const commit = (next: {
    order?: SpaceScreenLayout['order'];
    hidden?: SpaceScreenLayout['hidden'];
    hiddenMobile?: SpaceScreenLayout['hiddenMobile'];
    showBanner?: boolean;
    showBannerMobile?: boolean;
    overview?: SpaceScreenLayout['overview'];
    labels?: SpaceScreenLabelMap;
    noun?: SpaceNoun;
  }) => {
    const nextHidden = next.hidden ?? sanitizeSpaceScreenHidden(hidden);
    onLayoutChange({
      order: next.order ?? resolveSpaceScreenOrder(order),
      hidden: nextHidden,
      hiddenMobile: sanitizeSpaceScreenHiddenMobile(
        next.hiddenMobile ?? hiddenMobile,
        nextHidden,
      ),
      showBanner: next.showBanner ?? showBanner,
      showBannerMobile: next.showBannerMobile ?? showBannerMobile,
      overview: next.overview ?? savedOverview,
      labels: next.labels ?? sanitizeSpaceScreenLabels(labels),
      noun: next.noun ?? savedNoun,
    });
  };

  const nounLabel = (kind: SpaceNounKind): string => {
    switch (kind) {
      case 'space':
        return tSpaces('nounSpace');
      case 'community':
        return tSpaces('nounCommunity');
      case 'organisation':
        return tSpaces('nounOrganisation');
      case 'ecosystem':
        return tSpaces('nounEcosystem');
      case 'other':
        return tSpaces('nounOther');
      default:
        return kind;
    }
  };

  const otherValue =
    otherDraft ??
    (isSpaceScreenLabelLocale(localeCode)
      ? savedNoun.custom[localeCode] ?? ''
      : '');

  const writeNounKind = (kind: SpaceNounKind) => {
    if (kind === 'other') {
      commit({
        noun: {
          kind: 'other',
          custom: savedNoun.custom,
        },
      });
      return;
    }
    setOtherDraft(null);
    commit({ noun: { kind, custom: {} } });
  };

  const writeNounOther = (raw: string) => {
    const text = raw.slice(0, 48);
    setOtherDraft(text);
    const trimmed = text.trim();
    // Keep only the language being edited. Save fills the other languages,
    // the same way a renamed screen does.
    commit({
      noun: {
        kind: 'other',
        custom: trimmed ? { [localeCode]: trimmed } : {},
      },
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
      case 'ecosystem-navigation':
        return tSelectNavigation('ecosystem');
      case 'coherence':
        return tCommon('Signals');
      case 'calendar':
        return tCommon('Calendar');
      case 'quests':
        return tCommon('quests');
      case 'pipeline':
        return tCommon('Pipeline');
      case 'task-board':
        return tCommon('taskBoard');
      case 'agreements':
        return tCommon('Agreements');
      case 'treasury':
        return tCommon('Treasury');
      case 'wallet':
        return tNavigation('myWallet');
      case 'members':
        return tCommon('Members');
      case 'messages':
        return tNavigation('chat');
      case 'memory':
        return tCoherence('spaceMemory');
      default:
        return key;
    }
  };

  /** Screens turned on by their own space setting, not by the hidden list. */
  const ownSwitches: Partial<
    Record<
      SpaceScreenLayoutKey,
      {
        enabled: boolean;
        description: string;
        onChange: (enabled: boolean) => void;
      }
    >
  > = {
    pipeline: {
      enabled: pipelineEnabled,
      description: tSpaces('pipelineEnabledDescription'),
      onChange: onPipelineEnabledChange,
    },
    'task-board': {
      enabled: taskBoardEnabled,
      description: tSpaces('taskBoardEnabledDescription'),
      onChange: onTaskBoardEnabledChange,
    },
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

  const overviewNameFor = (key: SpaceOverviewSectionKey): string => {
    if (Object.prototype.hasOwnProperty.call(overviewEditing, key)) {
      return overviewEditing[key] ?? '';
    }
    return resolveSpaceOverviewLabel(
      overviewLabels,
      key,
      localeCode,
      labelForOverview(key),
    );
  };

  const writeOverviewLabel = (key: SpaceOverviewSectionKey, raw: string) => {
    const text = raw.slice(0, 48);
    setOverviewEditing((current) => ({ ...current, [key]: text }));
    const trimmed = text.trim();
    const next: SpaceOverviewLabelMap = { ...(overviewLabels ?? {}) };
    if (!trimmed || trimmed === labelForOverview(key)) {
      delete next[key];
    } else {
      next[key] = { [localeCode]: trimmed };
    }
    commit({
      overview: {
        ...savedOverview,
        labels: next,
      },
    });
  };

  const finishOverviewLabel = (key: SpaceOverviewSectionKey) => {
    setOverviewEditing((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const resetScreens = () => {
    setEditing({});
    setOverviewEditing({});
    setOtherDraft(null);
    onLayoutChange(defaultNewSpaceScreenLayout());
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-2 font-medium">{tSpaces('nounQuestion')}</p>
          <p className="text-1 text-neutral-11">{tSpaces('nounDescription')}</p>
        </div>
        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          role="radiogroup"
          aria-label={tSpaces('nounQuestion')}
        >
          {SPACE_NOUN_KINDS.map((kind) => {
            const selected = savedNoun.kind === kind;
            const Icon = SPACE_NOUN_ICONS[kind];
            return (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                className={cn(
                  'flex min-h-[5.5rem] cursor-pointer flex-col items-center justify-center gap-2 border px-3 py-3 text-center transition-colors',
                  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                  selected
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-transparent text-foreground hover:border-foreground/40',
                  disabled && 'cursor-not-allowed opacity-60',
                )}
                onClick={() => writeNounKind(kind)}
              >
                <Icon className="size-5 shrink-0 stroke-[1.5]" aria-hidden />
                <span className="text-2 font-medium leading-none">
                  {nounLabel(kind)}
                </span>
              </button>
            );
          })}
        </div>
        {savedNoun.kind === 'other' ? (
          <Input
            value={otherValue}
            maxLength={48}
            disabled={disabled}
            placeholder={tSpaces('nounOtherPlaceholder')}
            aria-label={tSpaces('nounOtherPlaceholder')}
            onChange={(event) => writeNounOther(event.target.value)}
            onBlur={() => setOtherDraft(null)}
          />
        ) : null}
      </div>
      <div className="flex items-center gap-3 py-1">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-2 font-medium">
            {tSpaces('screenBannerTitle')}
          </span>
          <span className="text-1 text-neutral-11">
            {tSpaces('screenBannerDescription')}
          </span>
        </div>
        <TipSwitch
          checked={showBanner}
          disabled={disabled}
          labelOn={tSpaces('screenToggleShown')}
          labelOff={tSpaces('screenToggleHidden')}
          onCheckedChange={(next) => {
            // Turning the web banner off resets mobile so the next enable
            // follows web again.
            commit({
              showBanner: next,
              showBannerMobile: next ? showBannerMobile : true,
            });
          }}
        />
        <RowOptionIcon
          parentOn={showBanner}
          active={showBannerMobile}
          disabled={disabled}
          labelActive={tSpaces('screenMobileShown')}
          labelInactive={tSpaces('screenMobileHidden')}
          labelUnavailable={tSpaces('screenMobileUnavailable')}
          onActiveChange={(next) => {
            commit({ showBannerMobile: next });
          }}
        >
          <MobilePhoneMark className="size-4" />
        </RowOptionIcon>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-2 font-medium">{tSpaces('screensTitle')}</p>
        <p className="text-1 text-neutral-11">
          {tSpaces('screensDescription')}
        </p>
      </div>
      <ul className="flex flex-col gap-3" aria-label={tSpaces('screensTitle')}>
        {rows.map((key, index) => {
          const fallback = labelFor(key);
          const label = nameFor(key).trim() || fallback;
          const ownSwitch = ownSwitches[key];
          const checked = ownSwitch ? ownSwitch.enabled : !hiddenSet.has(key);
          const isOverview = key === 'overview';
          return (
            <li key={key} className="border border-border p-3">
              <div className="flex items-center gap-3">
                <span className="w-6 shrink-0 text-right text-1 tabular-nums text-neutral-11">
                  {index + 1}
                </span>
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Input
                      value={nameFor(key)}
                      maxLength={48}
                      disabled={disabled}
                      placeholder={fallback}
                      aria-label={tSpaces('screensNamePlaceholder')}
                      onChange={(event) => writeLabel(key, event.target.value)}
                      onBlur={() => finishLabel(key)}
                    />
                    {ownSwitch ? (
                      <span className="text-1 text-neutral-11">
                        {ownSwitch.description}
                      </span>
                    ) : null}
                    {isOverview && overviewOpen ? (
                      <p className="text-1 text-neutral-11">
                        {tSpaces('overviewSectionsDescription')}
                      </p>
                    ) : null}
                  </div>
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
                </div>
                <div className="flex shrink-0 items-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={tSpaces('screenMoveUp', { screen: label })}
                    disabled={disabled || index === 0}
                    onClick={() =>
                      commit({
                        order: moveVisibleSpaceScreen(order, rows, key, -1),
                      })
                    }
                  >
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={tSpaces('screenMoveDown', { screen: label })}
                    disabled={disabled || index === rows.length - 1}
                    onClick={() =>
                      commit({
                        order: moveVisibleSpaceScreen(order, rows, key, 1),
                      })
                    }
                  >
                    <ArrowDown className="size-4" />
                  </Button>
                </div>
                <TipSwitch
                  checked={checked}
                  disabled={disabled}
                  labelOn={tSpaces('screenToggleShown')}
                  labelOff={tSpaces('screenToggleHidden')}
                  onCheckedChange={(next) => {
                    if (ownSwitch) {
                      ownSwitch.onChange(next);
                      // Off → drop mobile-only hide so re-enable follows web
                      // again.
                      if (!next) {
                        commit({
                          hiddenMobile: setSpaceScreenHiddenMobile(
                            hiddenMobile,
                            hidden,
                            key,
                            false,
                          ),
                        });
                      }
                      return;
                    }
                    const nextHidden = setSpaceScreenHidden(hidden, key, !next);
                    commit({
                      hidden: nextHidden,
                      // Web-off clears mobile-only hide.
                      hiddenMobile: next
                        ? sanitizeSpaceScreenHiddenMobile(
                            hiddenMobile,
                            nextHidden,
                          )
                        : setSpaceScreenHiddenMobile(
                            hiddenMobile,
                            nextHidden,
                            key,
                            false,
                          ),
                    });
                  }}
                />
                <RowOptionIcon
                  parentOn={checked}
                  active={!hiddenMobileSet.has(key)}
                  disabled={disabled}
                  labelActive={tSpaces('screenMobileShown')}
                  labelInactive={tSpaces('screenMobileHidden')}
                  labelUnavailable={tSpaces('screenMobileUnavailable')}
                  onActiveChange={(next) => {
                    commit({
                      hiddenMobile: setSpaceScreenHiddenMobile(
                        hiddenMobile,
                        hidden,
                        key,
                        !next,
                      ),
                    });
                  }}
                >
                  <MobilePhoneMark className="size-4" />
                </RowOptionIcon>
              </div>
              {isOverview && overviewOpen ? (
                <ul
                  id="space-overview-sections"
                  aria-label={tSpaces('overviewSectionsTitle')}
                  className="mt-3 flex flex-col gap-2"
                >
                  {overviewRows.map((sectionKey, sectionIndex) => {
                    const sectionFallback = labelForOverview(sectionKey);
                    const sectionLabel =
                      overviewNameFor(sectionKey).trim() || sectionFallback;
                    const sectionShown = !overviewHiddenSet.has(sectionKey);
                    const sectionInRail = overviewRailSet.has(sectionKey);
                    return (
                      <li
                        key={sectionKey}
                        className="flex flex-col gap-2 border border-border p-3 sm:flex-row sm:items-center sm:gap-3"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span className="w-6 shrink-0 text-right text-1 tabular-nums text-neutral-11">
                            {sectionIndex + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <Input
                              value={overviewNameFor(sectionKey)}
                              maxLength={48}
                              disabled={disabled}
                              placeholder={sectionFallback}
                              aria-label={tSpaces('screensNamePlaceholder')}
                              onChange={(event) =>
                                writeOverviewLabel(
                                  sectionKey,
                                  event.target.value,
                                )
                              }
                              onBlur={() => finishOverviewLabel(sectionKey)}
                            />
                          </div>
                          <div className="flex shrink-0 items-center">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={tSpaces('screenMoveUp', {
                                screen: sectionLabel,
                              })}
                              disabled={disabled || sectionIndex === 0}
                              onClick={() =>
                                commit({
                                  overview: {
                                    ...savedOverview,
                                    order: moveVisibleOverviewSection(
                                      savedOverview.order,
                                      sectionKey,
                                      -1,
                                    ),
                                  },
                                })
                              }
                            >
                              <ArrowUp className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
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
                                    ...savedOverview,
                                    order: moveVisibleOverviewSection(
                                      savedOverview.order,
                                      sectionKey,
                                      1,
                                    ),
                                  },
                                })
                              }
                            >
                              <ArrowDown className="size-4" />
                            </Button>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center justify-end gap-1 pl-9 sm:gap-2 sm:pl-0">
                          <TipSwitch
                            checked={sectionShown}
                            disabled={disabled}
                            labelOn={tSpaces('screenToggleShown')}
                            labelOff={tSpaces('screenToggleHidden')}
                            onCheckedChange={(next) => {
                              if (next && sectionKey === 'core-contributors') {
                                commit({
                                  overview: normalizeSpaceOverviewLayout(
                                    showOverviewSectionAfter(
                                      {
                                        order: overviewOrder,
                                        hidden: overviewHidden,
                                        rail: overviewRail,
                                        hiddenMobile: overviewHiddenMobile,
                                        labels: overviewLabels,
                                      },
                                      'core-contributors',
                                      CORE_CONTRIBUTORS_OVERVIEW_AFTER,
                                    ),
                                  ),
                                });
                                return;
                              }
                              const nextHidden = setSpaceOverviewHidden(
                                savedOverview.hidden,
                                sectionKey,
                                !next,
                              );
                              commit({
                                overview: {
                                  ...savedOverview,
                                  hidden: nextHidden,
                                  // Web-off clears mobile-only hide and rail.
                                  hiddenMobile: next
                                    ? sanitizeSpaceOverviewHiddenMobile(
                                        savedOverview.hiddenMobile,
                                        nextHidden,
                                      )
                                    : setSpaceOverviewHiddenMobile(
                                        savedOverview.hiddenMobile,
                                        nextHidden,
                                        sectionKey,
                                        false,
                                      ),
                                  ...(next
                                    ? {}
                                    : {
                                        rail: setSpaceOverviewRail(
                                          savedOverview.rail,
                                          sectionKey,
                                          false,
                                        ),
                                      }),
                                },
                              });
                            }}
                          />
                          <RowOptionIcon
                            parentOn={sectionShown}
                            active={sectionInRail}
                            disabled={disabled}
                            labelActive={tSpaces(
                              'overviewSectionRightPanelOn',
                              { screen: sectionLabel },
                            )}
                            labelInactive={tSpaces(
                              'overviewSectionRightPanelOff',
                              { screen: sectionLabel },
                            )}
                            labelUnavailable={tSpaces(
                              'overviewSectionRightPanelUnavailable',
                            )}
                            onActiveChange={(next) =>
                              commit({
                                overview: {
                                  ...savedOverview,
                                  rail: setSpaceOverviewRail(
                                    savedOverview.rail,
                                    sectionKey,
                                    next,
                                  ),
                                },
                              })
                            }
                          >
                            <PanelRight
                              className="size-4"
                              strokeWidth={1.75}
                              aria-hidden
                            />
                          </RowOptionIcon>
                          <RowOptionIcon
                            parentOn={sectionShown}
                            active={!overviewHiddenMobileSet.has(sectionKey)}
                            disabled={disabled}
                            labelActive={tSpaces('screenMobileShown')}
                            labelInactive={tSpaces('screenMobileHidden')}
                            labelUnavailable={tSpaces(
                              'screenMobileUnavailable',
                            )}
                            onActiveChange={(next) => {
                              commit({
                                overview: {
                                  ...savedOverview,
                                  hiddenMobile: setSpaceOverviewHiddenMobile(
                                    savedOverview.hiddenMobile,
                                    overviewHidden,
                                    sectionKey,
                                    !next,
                                  ),
                                },
                              });
                            }}
                          >
                            <MobilePhoneMark className="size-4" />
                          </RowOptionIcon>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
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
    </div>
  );
}
