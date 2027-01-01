'use client';

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, PanelRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  defaultHomeLayout,
  homeLayoutsEqual,
  moveVisibleHomeWidget,
  setHomeWidgetHidden,
  setHomeWidgetHiddenMobile,
  setHomeWidgetRail,
  visibleHomeWidgets,
  type HomeLayout,
  type HomeWidgetKey,
} from '@hypha-platform/core/home-layout';
import {
  MobilePhoneMark,
  RowOptionIcon,
  TipSwitch,
} from '@hypha-platform/epics/layout-row-controls';
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  TooltipProvider,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { HOME_HEADING_FONT, HomeTag } from './home-ui';

/** Title and one-line description of every widget, in the reader's language. */
export function useHomeWidgetText() {
  const t = useTranslations('HomeFeed');
  return (key: HomeWidgetKey): { title: string; description: string } => {
    switch (key) {
      case 'waiting-on-you':
        return {
          title: t('waitingOnYou'),
          description: t('widgetWaitingDescription'),
        };
      case 'my-adventures':
        return {
          title: t('widgetAdventures'),
          description: t('widgetAdventuresDescription'),
        };
      case 'my-drafts':
        return {
          title: t('widgetDrafts'),
          description: t('widgetDraftsDescription'),
        };
      case 'relevant-signals':
        return {
          title: t('widgetSignals'),
          description: t('widgetSignalsDescription'),
        };
      case 'spaces-for-you':
        return {
          title: t('widgetSpaces'),
          description: t('widgetSpacesDescription'),
        };
      case 'my-wallet':
        return {
          title: t('widgetWallet'),
          description: t('widgetWalletDescription'),
        };
      case 'calls':
        return {
          title: t('widgetCalls'),
          description: t('widgetCallsDescription'),
        };
      case 'across-the-platform':
        return {
          title: t('widgetPlatform'),
          description: t('widgetPlatformDescription'),
        };
    }
  };
}

/**
 * Customize Home: turn widgets on and off, reorder them, send each to the
 * main column or the right rail, and hide it on mobile. The same row controls
 * as the Space screens editor. Nothing on Home changes while the sheet is
 * open: the choices are a draft until SAVE LAYOUT, and closing the sheet
 * drops them.
 */
export function HomeCustomizeSheet({
  open,
  onOpenChange,
  layout,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The layout Home shows now. */
  layout: HomeLayout;
  /** Stores the layout. `null` stores "no choice", which is the default. */
  onSave: (layout: HomeLayout | null) => Promise<void>;
}) {
  const t = useTranslations('HomeFeed');
  const tSpaces = useTranslations('Spaces');
  const tCommon = useTranslations('Common');
  const textOf = useHomeWidgetText();
  const [draft, setDraft] = useState<HomeLayout>(layout);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // Each opening starts from what Home shows, not from an abandoned draft.
  useEffect(() => {
    if (!open) return;
    setDraft(layout);
    setFailed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens
  }, [open]);

  const visible = visibleHomeWidgets(draft);
  const hidden = new Set(draft.hidden);
  const rail = new Set(draft.rail);
  const hiddenMobile = new Set(draft.hiddenMobile);
  const defaults = defaultHomeLayout();
  const isDefault = homeLayoutsEqual(draft, defaults);
  const changed = !homeLayoutsEqual(draft, layout);

  const save = async () => {
    setSaving(true);
    setFailed(false);
    try {
      await onSave(isDefault ? null : draft);
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <SheetContent
        side="right"
        closeLabel={tCommon('close')}
        className="flex w-full max-w-none flex-col gap-0 border-border p-0 sm:max-w-[500px]"
        data-testid="home-customize-sheet"
      >
        <SheetHeader className="shrink-0 space-y-1.5 border-b border-border px-6 py-5 pe-12 text-left">
          <SheetTitle
            className="text-[24px] font-normal leading-tight"
            style={HOME_HEADING_FONT}
          >
            {t('customizeTitle')}
          </SheetTitle>
          <SheetDescription className="text-[13px]">
            {t('customizeDescription')}
          </SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
          <TooltipProvider delayDuration={200}>
            <ul className="flex min-w-0 flex-col gap-2">
              {draft.order.map((key) => {
                const { title, description } = textOf(key);
                const shown = !hidden.has(key);
                const inRail = rail.has(key);
                const position = visible.indexOf(key);
                return (
                  <li
                    key={key}
                    className={cn(
                      'flex flex-col gap-2 border border-border p-3 sm:flex-row sm:items-center sm:gap-3',
                      !shown && 'bg-muted/40',
                    )}
                    data-testid={`home-customize-row-${key}`}
                    data-shown={shown ? 'true' : 'false'}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <div className="flex shrink-0 items-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={tSpaces('screenMoveUp', {
                            screen: title,
                          })}
                          disabled={saving || !shown || position <= 0}
                          onClick={() =>
                            setDraft((current) =>
                              moveVisibleHomeWidget(current, key, -1),
                            )
                          }
                        >
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={tSpaces('screenMoveDown', {
                            screen: title,
                          })}
                          disabled={
                            saving ||
                            !shown ||
                            position < 0 ||
                            position >= visible.length - 1
                          }
                          onClick={() =>
                            setDraft((current) =>
                              moveVisibleHomeWidget(current, key, 1),
                            )
                          }
                        >
                          <ArrowDown className="size-4" />
                        </Button>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              'min-w-0 truncate text-[14px] font-medium',
                              shown
                                ? 'text-foreground'
                                : 'text-muted-foreground',
                            )}
                          >
                            {title}
                          </span>
                          <span data-testid={`home-customize-slot-${key}`}>
                            <HomeTag>
                              {!shown
                                ? t('slotHidden')
                                : inRail
                                ? t('slotRail')
                                : t('slotMain')}
                            </HomeTag>
                          </span>
                        </div>
                        <p className="text-[12px] text-muted-foreground">
                          {description}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
                      <RowOptionIcon
                        parentOn={shown}
                        active={inRail}
                        disabled={saving}
                        labelActive={t('railOn', { widget: title })}
                        labelInactive={t('railOff', { widget: title })}
                        labelUnavailable={tSpaces(
                          'overviewSectionRightPanelUnavailable',
                        )}
                        onActiveChange={(next) =>
                          setDraft((current) =>
                            setHomeWidgetRail(current, key, next),
                          )
                        }
                      >
                        <PanelRight className="size-4" aria-hidden />
                      </RowOptionIcon>
                      <RowOptionIcon
                        parentOn={shown}
                        active={!hiddenMobile.has(key)}
                        disabled={saving}
                        labelActive={tSpaces('screenMobileShown')}
                        labelInactive={tSpaces('screenMobileHidden')}
                        labelUnavailable={tSpaces('screenMobileUnavailable')}
                        onActiveChange={(next) =>
                          setDraft((current) =>
                            setHomeWidgetHiddenMobile(current, key, !next),
                          )
                        }
                      >
                        <MobilePhoneMark className="size-4" />
                      </RowOptionIcon>
                      <TipSwitch
                        checked={shown}
                        disabled={saving}
                        labelOn={tSpaces('screenToggleShown')}
                        labelOff={tSpaces('screenToggleHidden')}
                        onCheckedChange={(next) =>
                          setDraft((current) =>
                            setHomeWidgetHidden(current, key, !next),
                          )
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </TooltipProvider>
          <div className="flex min-w-0 flex-col gap-2 border border-border bg-card p-4">
            <p className="text-[12px] font-semibold text-foreground">
              {t('customizeHowTitle')}
            </p>
            <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[12px] text-muted-foreground">
              <li>{t('customizeHowSaved')}</li>
              <li>{t('customizeHowRail')}</li>
              <li>{t('customizeHowMobile')}</li>
            </ul>
          </div>
        </div>
        <SheetFooter className="shrink-0 flex-col gap-3 border-t border-border px-6 py-4 sm:flex-col sm:space-x-0">
          {failed ? (
            <p
              role="alert"
              className="text-[12px] text-error-11"
              data-testid="home-customize-error"
            >
              {t('customizeSaveFailed')}
            </p>
          ) : null}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={saving || isDefault}
              onClick={() => setDraft(defaultHomeLayout())}
              data-testid="home-customize-reset"
            >
              {t('customizeReset')}
            </Button>
            <Button
              type="button"
              disabled={saving || !changed}
              onClick={() => void save()}
              data-testid="home-customize-save"
            >
              {saving ? t('customizeSaving') : t('customizeSave')}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
