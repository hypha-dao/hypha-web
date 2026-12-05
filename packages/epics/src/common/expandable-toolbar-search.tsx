'use client';

import { useEffect, useRef, useState } from 'react';
import { SearchIcon, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Input } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

type ExpandableToolbarSearchProps = {
  value?: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  testId?: string;
};

/**
 * Desktop keeps the search field in the row.
 * On a phone the field is a square icon so the other controls stay on screen.
 * Tap the icon and the field grows across the whole toolbar.
 */
export function ExpandableToolbarSearch({
  value,
  onChange,
  placeholder,
  ariaLabel,
  testId,
}: ExpandableToolbarSearchProps) {
  const tCommon = useTranslations('Common');
  const [open, setOpen] = useState(false);
  const [uncontrolled, setUncontrolled] = useState('');
  const [grown, setGrown] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const text = value ?? uncontrolled;
  const filtering = text.trim().length > 0;

  useEffect(() => {
    if (!open) {
      setGrown(false);
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      setGrown(true);
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const emit = (next: string) => {
    if (value === undefined) setUncontrolled(next);
    onChange(next);
  };

  return (
    <>
      <div className="hidden min-w-0 flex-1 sm:block">
        <Input
          type="search"
          value={text}
          placeholder={placeholder}
          aria-label={ariaLabel}
          data-testid={testId}
          leftIcon={<SearchIcon className="text-accent-9" size="16px" />}
          rootClassName="min-w-0 w-full"
          className="min-w-0"
          onChange={(event) => emit(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
        />
      </div>
      <div className="sm:hidden">
        <button
          type="button"
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center border border-border',
            filtering
              ? 'bg-foreground text-background'
              : 'bg-neutral-1 text-foreground',
          )}
          aria-label={ariaLabel}
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <SearchIcon className="size-4" aria-hidden />
        </button>
        {open ? (
          <div
            data-toolbar-search-overlay=""
            className="absolute inset-y-0 left-0 z-20 flex min-w-0 items-center overflow-hidden bg-page-background transition-[width] duration-200 ease-out motion-reduce:transition-none"
            style={{ width: grown ? '100%' : '2.5rem' }}
          >
            <div className="relative flex h-10 w-full min-w-full items-center">
              <Input
                ref={inputRef}
                type="search"
                value={text}
                placeholder={placeholder}
                aria-label={ariaLabel}
                leftIcon={<SearchIcon className="text-accent-9" size="16px" />}
                rootClassName="min-w-0 w-full"
                className="min-w-0 pr-12"
                onChange={(event) => emit(event.target.value)}
                onBlur={(event) => {
                  const next = event.relatedTarget;
                  const overlay = event.currentTarget.closest(
                    '[data-toolbar-search-overlay]',
                  );
                  if (next instanceof Node && overlay?.contains(next)) return;
                  setOpen(false);
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === 'Escape') setOpen(false);
                }}
              />
              <button
                type="button"
                className="absolute right-1 z-10 flex h-8 w-8 items-center justify-center text-foreground"
                aria-label={tCommon('close')}
                onPointerDown={(event) => {
                  event.preventDefault();
                  setOpen(false);
                }}
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
