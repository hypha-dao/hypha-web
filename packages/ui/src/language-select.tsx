'use client';

import { useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';

import { cn } from '@hypha-platform/ui-utils';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './dropdown-menu';

type LocaleOption = {
  code: string;
  label: string;
  shortLabel: string;
};

type LanguageSelectProps = {
  currentLocale: string;
  locales: LocaleOption[];
  onLocaleChange: (locale: string) => void;
  ariaLabel?: string;
  /**
   * `header` is the toolbar trigger.
   * `menu` is a row inside the profile sheet: the icon stays with the menu,
   * and the choices open under that row.
   * `banner` is the same toolbar trigger drawn over an image (white, with a
   * soft shadow): icon only below `md`, short code from `md` up.
   */
  variant?: 'header' | 'menu' | 'banner';
  /**
   * `submenu` puts the locale choices in the surrounding dropdown so arrow
   * keys can reach them. `inline` expands them under the row, for the sheet.
   */
  navigation?: 'inline' | 'submenu';
  /** Small muted note under the choices (`header` and `banner` only). */
  footerNote?: string;
};

/**
 * MenuTop language trigger — same 36px chrome rhythm as icon buttons / avatar.
 * Square, quiet ink, no ring slab; thin Lucide globe matching label colour.
 */
const languageTriggerClassName = cn(
  'box-border flex h-[36px] min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 px-2.5',
  'isolate overflow-hidden rounded-none bg-transparent text-neutral-11 outline-none',
  'text-[11px] font-semibold uppercase tracking-[0.12em]',
  'transition-colors duration-150',
  'hover:bg-foreground/5 hover:text-foreground',
  'focus-visible:ring-1 focus-visible:ring-ring',
  'data-[state=open]:bg-foreground/5 data-[state=open]:text-foreground',
  '[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25] [&_svg]:text-current',
);

/** Over a banner image: same footprint as the white-label account control. */
const bannerTriggerClassName = cn(
  'box-border flex size-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full',
  'bg-transparent text-white/85 outline-none transition-colors',
  '[filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.6))]',
  'hover:bg-white/15 hover:text-white',
  'focus-visible:ring-2 focus-visible:ring-white/70',
  'data-[state=open]:bg-white/15 data-[state=open]:text-white',
  'md:w-auto md:min-w-[4.25rem] md:px-3',
  '[&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-current md:[&_svg]:size-4',
  'text-2 font-medium uppercase tracking-[0.08em]',
);

const menuRowClass =
  'flex min-h-10 w-full items-center gap-2 px-3 text-left text-2 font-normal leading-5 text-foreground transition-colors hover:bg-muted/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25] [&_svg]:text-muted-foreground';

export function LanguageSelect({
  currentLocale,
  locales,
  onLocaleChange,
  ariaLabel = 'Select language',
  variant = 'header',
  navigation = 'inline',
  footerNote,
}: LanguageSelectProps) {
  const currentMeta = locales.find((l) => l.code === currentLocale);

  if (variant === 'menu') {
    const menuProps = {
      currentLocale,
      locales,
      onLocaleChange,
      ariaLabel,
      currentShortLabel: currentMeta?.shortLabel ?? currentLocale.toUpperCase(),
    };
    if (navigation === 'submenu') return <LanguageSubmenu {...menuProps} />;
    return <LanguageMenu {...menuProps} />;
  }

  return (
    <DropdownMenu modal={true}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          aria-haspopup="menu"
          data-language-select-trigger
          className={
            variant === 'banner'
              ? bannerTriggerClassName
              : languageTriggerClassName
          }
        >
          <Globe
            className="craft-icon"
            strokeWidth={variant === 'banner' ? 1.75 : 1.25}
            aria-hidden
          />
          <span className="sr-only">{currentMeta?.label ?? currentLocale}</span>
          <span
            className={cn(
              'leading-none tabular-nums',
              variant === 'banner' && 'hidden md:inline',
            )}
            aria-hidden
          >
            {currentMeta?.shortLabel ?? currentLocale.toUpperCase()}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={6}
        collisionPadding={12}
        className={cn(
          'z-[120]',
          'w-[var(--radix-dropdown-menu-trigger-width)] min-w-[10.5rem] border border-border/90',
          'bg-popover px-1 py-1 text-popover-foreground shadow-xl',
        )}
      >
        {locales.map((locale) => {
          const active = locale.code === currentLocale;
          return (
            <DropdownMenuItem
              key={locale.code}
              textValue={`${locale.label} ${locale.shortLabel}`}
              onSelect={(event) => {
                if (active) {
                  event.preventDefault();
                  return;
                }
                onLocaleChange(locale.code);
              }}
              className={cn(
                'min-h-0 gap-2 rounded-md px-2 py-1.5 text-2 leading-tight',
                active &&
                  'cursor-default bg-neutral-3/90 text-foreground focus:bg-neutral-3/90 focus:text-foreground data-[highlighted]:bg-neutral-3/90',
              )}
              aria-current={active ? 'true' : undefined}
            >
              <span
                className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground"
                aria-hidden
              >
                {active ? (
                  <Check className="craft-icon" strokeWidth={1.25} />
                ) : null}
              </span>
              <span className="min-w-0 flex-1 truncate text-left text-2 font-normal">
                {locale.label}
                <span className="ml-1.5 text-2 font-normal text-muted-foreground">
                  {locale.shortLabel}
                </span>
              </span>
            </DropdownMenuItem>
          );
        })}
        {footerNote ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="max-w-[16rem] px-2 pb-1 pt-1 text-1 font-normal leading-snug text-muted-foreground">
              {footerNote}
            </DropdownMenuLabel>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LanguageSubmenu({
  currentLocale,
  locales,
  onLocaleChange,
  ariaLabel,
  currentShortLabel,
}: {
  currentLocale: string;
  locales: LocaleOption[];
  onLocaleChange: (locale: string) => void;
  ariaLabel: string;
  currentShortLabel: string;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className={cn(menuRowClass, 'rounded-none')}>
        <Globe className="craft-icon" strokeWidth={1.25} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{ariaLabel}</span>
        <span className="text-1 font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {currentShortLabel}
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        className="max-h-64 min-w-[12rem] overflow-y-auto p-1"
        collisionPadding={12}
      >
        {locales.map((locale) => {
          const active = locale.code === currentLocale;
          return (
            <DropdownMenuItem
              key={locale.code}
              textValue={`${locale.label} ${locale.shortLabel}`}
              className={cn(
                menuRowClass,
                'rounded-none',
                active && 'bg-muted/60',
              )}
              aria-current={active ? 'true' : undefined}
              onSelect={(event) => {
                if (active) {
                  event.preventDefault();
                  return;
                }
                onLocaleChange(locale.code);
              }}
            >
              <span
                className="flex size-3.5 shrink-0 items-center justify-center"
                aria-hidden
              >
                {active ? (
                  <Check className="craft-icon" strokeWidth={1.25} />
                ) : null}
              </span>
              <span className="min-w-0 flex-1 truncate text-left">
                {locale.label}
              </span>
              <span className="text-1 text-muted-foreground">
                {locale.shortLabel}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function LanguageMenu({
  currentLocale,
  locales,
  onLocaleChange,
  ariaLabel,
  currentShortLabel,
}: {
  currentLocale: string;
  locales: LocaleOption[];
  onLocaleChange: (locale: string) => void;
  ariaLabel: string;
  currentShortLabel: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        type="button"
        className={menuRowClass}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Globe className="craft-icon" strokeWidth={1.25} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{ariaLabel}</span>
        <span className="text-1 font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {currentShortLabel}
        </span>
        <ChevronDown
          className={cn(
            'craft-icon transition-transform',
            open && 'rotate-180',
          )}
          strokeWidth={1.25}
          aria-hidden
        />
      </button>
      {open ? (
        <div className="max-h-64 overflow-y-auto pb-1">
          {locales.map((locale) => {
            const active = locale.code === currentLocale;
            return (
              <button
                key={locale.code}
                type="button"
                className={cn(menuRowClass, 'pl-9', active && 'bg-muted/60')}
                aria-current={active ? 'true' : undefined}
                onClick={() => {
                  if (active) return;
                  onLocaleChange(locale.code);
                }}
              >
                <span
                  className="flex size-3.5 shrink-0 items-center justify-center"
                  aria-hidden
                >
                  {active ? (
                    <Check className="craft-icon" strokeWidth={1.25} />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 truncate text-left">
                  {locale.label}
                </span>
                <span className="text-1 text-muted-foreground">
                  {locale.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
