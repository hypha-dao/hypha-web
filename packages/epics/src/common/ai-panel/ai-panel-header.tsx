'use client';

import { ReactNode, useMemo } from 'react';
import { PanelLeftClose } from 'lucide-react';
import { Space, useSpacesBySlugs } from '@hypha-platform/core/client';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useAiPanel } from '../human-chat-panel-context';
import { getDhoSpaceSlugFromPathname } from '../get-dho-space-slug-from-pathname';
import { MemberHomeMark } from '../../people/components/member-home-mark';
import { SpaceSwitcherMark } from '../../spaces/components/space-switcher-option';
import { resolveSpaceDisplayLogoUrl } from '../../spaces/utils/resolve-space-display-logo-url';
import { cn } from '@hypha-platform/ui-utils';

function getDisplayIcon(
  space: Space | undefined,
  preferredVariant: 'light' | 'dark',
): string | null {
  return resolveSpaceDisplayLogoUrl(space, preferredVariant);
}

/** Labeled identity stays 40px inside the 70px bar. Icon chrome stays 36px. */
const SPACE_TITLE_CLASS =
  'inline-flex h-[40px] w-full min-w-0 items-center justify-center gap-2 rounded-none border-0 bg-transparent px-2 text-2 font-medium leading-snug tracking-tight text-foreground';

/**
 * AI panel chrome: current space (or network) as a static label.
 * Space switching lives in the app menu top / spaces rail — not duplicated here.
 */
export function AiPanelHeader({
  showCloseButton = true,
  onCloseButtonClick,
  leftSlot,
  rightSlot,
  className,
  collapseLeftSlotAtMd = false,
}: {
  showCloseButton?: boolean;
  onCloseButtonClick?: () => void;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
  className?: string;
  /**
   * Hide the leading slot from the `md` breakpoint up and drop its grid column.
   * The desktop icon rail already owns the menu trigger; below `md` the rail
   * is not shown, so the slot stays.
   */
  collapseLeftSlotAtMd?: boolean;
}) {
  const { closeAiPanel } = useAiPanel();
  const t = useTranslations('AiPanel');
  const { resolvedTheme } = useTheme();
  const pathname = usePathname();
  const activeSpaceSlug = useMemo(
    () => getDhoSpaceSlugFromPathname(pathname),
    [pathname],
  );
  const { spaces: activeSpaces } = useSpacesBySlugs(
    activeSpaceSlug ? [activeSpaceSlug] : [],
    false,
  );
  const activeSpace = activeSpaces[0];
  const logoVariant = resolvedTheme === 'dark' ? 'dark' : 'light';
  const currentTitle =
    activeSpace?.title?.trim() || activeSpaceSlug?.trim() || t('networkTitle');
  const currentIcon = getDisplayIcon(activeSpace, logoVariant);

  const showLeftSlot = Boolean(leftSlot);
  const reserveDesktopLeftColumn = showLeftSlot && !collapseLeftSlotAtMd;

  return (
    <div
      className={cn(
        'grid h-[var(--menu-top-height,70px)] min-w-0 flex-shrink-0 items-center gap-3 border-b border-border/70 bg-page-background py-2 dark:bg-background-2',
        reserveDesktopLeftColumn
          ? 'grid-cols-[2.25rem_minmax(0,1fr)_2.25rem] ps-4 pe-4'
          : 'grid-cols-[minmax(0,1fr)_2.25rem] ps-4 pe-4',
        showLeftSlot &&
          collapseLeftSlotAtMd &&
          'max-md:grid-cols-[2.25rem_minmax(0,1fr)_2.25rem]',
        className,
      )}
    >
      {showLeftSlot ? (
        <div
          className={cn(
            'flex h-[36px] w-[36px] shrink-0 items-center justify-center',
            collapseLeftSlotAtMd && 'md:hidden',
          )}
        >
          {leftSlot}
        </div>
      ) : null}

      <div className="min-w-0">
        <div className="mx-auto flex w-full min-w-0 justify-center">
          <div className={SPACE_TITLE_CLASS}>
            {currentIcon ? (
              <SpaceSwitcherMark iconUrl={currentIcon} alt={currentTitle} />
            ) : (
              <MemberHomeMark className="h-6 w-6" />
            )}
            <span className="min-w-0 truncate text-center leading-snug">
              {currentTitle}
            </span>
          </div>
        </div>
      </div>

      <div className="flex h-[36px] w-[36px] shrink-0 items-center justify-end">
        {rightSlot ? (
          rightSlot
        ) : showCloseButton ? (
          <button
            type="button"
            onClick={onCloseButtonClick ?? closeAiPanel}
            className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            title={t('hidePanel')}
            aria-label={t('closePanel')}
          >
            <PanelLeftClose className="craft-icon" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
