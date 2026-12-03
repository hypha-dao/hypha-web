'use client';

import type { ReactNode } from 'react';
import { Globe } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden>
      {children}
    </svg>
  );
}

function FocusLayoutIcon() {
  return (
    <LayoutIcon>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" />
    </LayoutIcon>
  );
}

function ExpandedLayoutIcon() {
  return (
    <LayoutIcon>
      <circle cx="12" cy="12" r="8" />
    </LayoutIcon>
  );
}

function CompleteLayoutIcon() {
  return <Globe aria-hidden />;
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
    <DropdownMenu>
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
        sideOffset={6}
        className="min-w-[14rem] rounded-none border-border bg-background-2 p-1 shadow-none"
      >
        <DropdownMenuRadioGroup
          value={mode}
          onValueChange={(value) => {
            if (isAppLayoutMode(value)) writeAppLayoutMode(value);
          }}
        >
          {APP_LAYOUT_MODES.map((item) => {
            const Icon = MODE_ICON[item];
            return (
              <DropdownMenuRadioItem
                key={item}
                value={item}
                className="items-center gap-2 rounded-none py-2 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25]"
              >
                <Icon />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span>{t(LABEL_KEY[item])}</span>
                  <span className="text-1 text-muted-foreground">
                    {t(HINT_KEY[item])}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
