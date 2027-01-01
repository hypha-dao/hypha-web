'use client';

import type { ReactNode } from 'react';
import { Check, Earth } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  useIsMobile,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { APP_CHROME_ICON_TRIGGER } from './chrome-radius';
import {
  APP_LAYOUT_MODES,
  isAppLayoutMode,
  isPathIncludedInAppLayout,
  writeAppLayoutMode,
  type AppLayoutMode,
} from './app-layout-mode';
import { spacesTabHref } from './app-navigation-session';
import { getDhoSpaceSlugFromPathname } from './get-dho-space-slug-from-pathname';
import { useMemberIntelligence } from './member-intelligence-swr';
import { useAppLayoutMode } from './use-app-layout-mode';

const LABEL_KEY: Record<
  AppLayoutMode,
  'layoutFocus' | 'layoutExpanded' | 'layoutComplete'
> = {
  focus: 'layoutFocus',
  expanded: 'layoutExpanded',
  complete: 'layoutComplete',
};

const HINT_KEY: Record<
  AppLayoutMode,
  'layoutFocusHint' | 'layoutExpandedHint' | 'layoutCompleteHint'
> = {
  focus: 'layoutFocusHint',
  expanded: 'layoutExpandedHint',
  complete: 'layoutCompleteHint',
};

function LayoutIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="craft-icon"
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** Empty circle — Focus / Space. */
function FocusLayoutIcon() {
  return (
    <LayoutIcon>
      <circle cx="12" cy="12" r="8" />
    </LayoutIcon>
  );
}

/** Concentric rings — Expanded / Ecosystem (stroke only; a filled centre
 * read as a selected radio next to Focus’s empty circle). */
function ExpandedLayoutIcon() {
  return (
    <LayoutIcon>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5.5" />
      <circle cx="12" cy="12" r="2" />
    </LayoutIcon>
  );
}

/** Continent globe — Complete / Network. */
function CompleteLayoutIcon() {
  return <Earth className="craft-icon" strokeWidth={1.25} aria-hidden />;
}

const MODE_ICON: Record<AppLayoutMode, () => ReactNode> = {
  focus: FocusLayoutIcon,
  expanded: ExpandedLayoutIcon,
  complete: CompleteLayoutIcon,
};

/** Closed value: icon, name, and the Space / Ecosystem / Network hint. */
export function LayoutModeValue({ mode }: { mode: AppLayoutMode }) {
  const t = useTranslations('Navigation');
  const Icon = MODE_ICON[mode];
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Icon />
      <span className="min-w-0 truncate text-left text-2 font-normal">
        {t(LABEL_KEY[mode])}
        <span className="ml-1.5 font-normal text-muted-foreground">
          {t(HINT_KEY[mode])}
        </span>
      </span>
    </span>
  );
}

/** The Focus / Expanded / Complete menu used in the top bar and invite dialog. */
export function LayoutModeMenuContent({
  mode,
  onSelect,
}: {
  mode: AppLayoutMode;
  onSelect: (mode: AppLayoutMode) => void;
}) {
  const t = useTranslations('Navigation');
  return (
    <>
      <DropdownMenuLabel className="px-2 py-1.5 text-1 font-medium text-muted-foreground">
        {t('layoutMenu')}
      </DropdownMenuLabel>
      {APP_LAYOUT_MODES.map((item) => {
        const Icon = MODE_ICON[item];
        const selected = item === mode;
        return (
          <DropdownMenuItem
            key={item}
            role="menuitemradio"
            aria-checked={selected}
            textValue={`${t(LABEL_KEY[item])} ${t(HINT_KEY[item])}`}
            className={cn(
              'min-h-0 justify-between gap-2 rounded-md px-2 py-1.5 text-2 leading-tight',
              selected
                ? 'cursor-default bg-accent font-medium text-accent-foreground focus:bg-accent focus:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground [&_svg]:text-foreground'
                : 'font-normal',
            )}
            onSelect={() => {
              if (isAppLayoutMode(item)) onSelect(item);
            }}
          >
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <Icon />
              <span className="min-w-0 truncate text-left text-2">
                {t(LABEL_KEY[item])}
                <span className="ml-1.5 text-2 font-normal text-muted-foreground">
                  {t(HINT_KEY[item])}
                </span>
              </span>
            </span>
            <Check
              className={cn(
                'size-3.5 shrink-0',
                selected ? 'opacity-100' : 'opacity-0',
              )}
              aria-hidden
            />
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

/** Top-bar control, beside language, for Focus, Expanded, and Complete. */
export function LayoutContextSwitch() {
  const t = useTranslations('Navigation');
  const isPhone = useIsMobile() === true;
  const lang = useLocale();
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const mode = useAppLayoutMode();
  const { data: membership } = useMemberIntelligence();
  const membershipSlugs = (membership?.spaces ?? [])
    .map((space) => space.slug?.trim())
    .filter((slug): slug is string => Boolean(slug));
  const CurrentIcon = MODE_ICON[mode];
  const currentLabel = t(LABEL_KEY[mode]);

  const selectMode = (item: AppLayoutMode) => {
    writeAppLayoutMode(item);
    if (isPathIncludedInAppLayout(item, pathname)) return;
    // Back to the space last open. The Spaces menu item opens the list.
    router.push(
      spacesTabHref({
        lang,
        membershipSlugs,
        currentSlug: getDhoSpaceSlugFromPathname(pathname),
      }),
    );
  };

  // Phone stays in Focus. Hide the control before hydration too (`max-md`
  // matches the phone breakpoint), so it does not flash on a narrow screen.
  // iPad and desktop keep the menu.
  if (isPhone) return null;

  return (
    <div className="max-md:hidden">
      <DropdownMenu modal={true}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(APP_CHROME_ICON_TRIGGER, 'text-foreground')}
            title={`${t('layoutMenu')}: ${currentLabel}`}
            aria-label={`${t('layoutMenu')}, ${currentLabel}`}
          >
            <CurrentIcon />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          side="bottom"
          sideOffset={6}
          collisionPadding={12}
          className={cn(
            'z-[120]',
            'min-w-[10.5rem] border border-border/90',
            'bg-popover px-1 py-1 text-popover-foreground shadow-xl',
          )}
        >
          <LayoutModeMenuContent mode={mode} onSelect={selectMode} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
