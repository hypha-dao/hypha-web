'use client';

import type { ReactNode } from 'react';
import { Globe } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { APP_CHROME_ICON_TRIGGER } from './chrome-radius';
import {
  APP_LAYOUT_MODES,
  isAppLayoutMode,
  writeAppLayoutMode,
  type AppLayoutMode,
} from './app-layout-mode';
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

function FocusLayoutIcon() {
  return (
    <LayoutIcon>
      <circle cx="12" cy="12" r="8" />
    </LayoutIcon>
  );
}

/** Circle split in three, matching the ecosystem mark. */
function ExpandedLayoutIcon() {
  return (
    <LayoutIcon>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4c.9 2.6.35 5.4 0 8" />
      <path d="M12 12C10.2 13.55 7.55 15.15 5.07 16" />
      <path d="M12 12c1.8 1.55 4.45 3.15 6.93 4" />
    </LayoutIcon>
  );
}

function CompleteLayoutIcon() {
  return <Globe className="craft-icon" strokeWidth={1.25} aria-hidden />;
}

const MODE_ICON: Record<AppLayoutMode, () => ReactNode> = {
  focus: FocusLayoutIcon,
  expanded: ExpandedLayoutIcon,
  complete: CompleteLayoutIcon,
};

/** Top-bar control, beside language, for Focus, Expanded, and Complete. */
export function LayoutContextSwitch() {
  const t = useTranslations('Navigation');
  const mode = useAppLayoutMode();
  const CurrentIcon = MODE_ICON[mode];
  const currentLabel = t(LABEL_KEY[mode]);

  return (
    <DropdownMenu modal={true}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(APP_CHROME_ICON_TRIGGER, 'text-foreground')}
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
                'min-h-0 gap-2 rounded-md px-2 py-1.5 text-2 leading-tight',
                selected &&
                  'cursor-default bg-neutral-3/90 text-foreground focus:bg-neutral-3/90 focus:text-foreground data-[highlighted]:bg-neutral-3/90',
              )}
              onSelect={() => {
                if (isAppLayoutMode(item)) writeAppLayoutMode(item);
              }}
            >
              <Icon />
              <span className="min-w-0 flex-1 truncate text-left text-2 font-normal">
                {t(LABEL_KEY[item])}
                <span className="ml-1.5 text-2 font-normal text-muted-foreground">
                  {t(HINT_KEY[item])}
                </span>
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
