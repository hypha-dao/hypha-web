'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { SearchIcon, X } from 'lucide-react';
import { Input } from './input';
import { cn } from '@hypha-platform/ui-utils';

export type ExpandableToolbarSearchProps = {
  value?: string;
  defaultValue?: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  closeLabel?: string;
  testId?: string;
  disabled?: boolean;
  /**
   * When true, only the phone icon is rendered. The caller keeps its own
   * field for wider screens, so that field does not change.
   */
  mobileOnly?: boolean;
  /** Wrapper shown from the `sm` breakpoint up. */
  desktopClassName?: string;
  rootClassName?: string;
  inputClassName?: string;
  iconClassName?: string;
  /** `compact` matches a 24px toolbar. */
  size?: 'default' | 'compact';
};

/**
 * Wider screens keep the search field.
 * On a phone it is a square icon. Tap it and the field grows across the
 * nearest positioned toolbar.
 */
export function ExpandableToolbarSearch({
  value,
  defaultValue = '',
  onChange,
  placeholder,
  ariaLabel,
  closeLabel = 'Close',
  testId,
  disabled = false,
  mobileOnly = false,
  desktopClassName = 'hidden min-w-0 flex-1 sm:block',
  rootClassName,
  inputClassName,
  iconClassName = 'text-accent-9',
  size = 'default',
}: ExpandableToolbarSearchProps) {
  const [open, setOpen] = useState(false);
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const [grown, setGrown] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const text = value ?? uncontrolled;
  const filtering = text.trim().length > 0;
  const compact = size === 'compact';
  // `type="search"` draws its own clear control. Ours is the only one.
  const hideNativeClear =
    '[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:hidden';

  useEffect(() => {
    if (!open) {
      setGrown(false);
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      setGrown(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (overlayRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const emit = (next: string) => {
    if (value === undefined) setUncontrolled(next);
    onChange(next);
  };

  const reset = (keepOpen: boolean, focus?: HTMLInputElement | null) => {
    emit('');
    if (!keepOpen) {
      setOpen(false);
      return;
    }
    (focus ?? inputRef.current)?.focus({ preventScroll: true });
  };

  const openField = () => {
    if (disabled) return;
    // Focus in the tap itself. A later frame is not a user gesture on
    // iPhone, so the keyboard would not open.
    openedAtRef.current = Date.now();
    flushSync(() => setOpen(true));
    inputRef.current?.focus({ preventScroll: true });
  };

  return (
    <>
      {mobileOnly ? null : (
        <div className={cn('relative', desktopClassName)}>
          <Input
            ref={desktopInputRef}
            type="search"
            value={text}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={ariaLabel}
            data-testid={testId}
            leftIcon={
              <SearchIcon
                className={iconClassName}
                size="16px"
                data-space-search-icon=""
              />
            }
            rootClassName={cn('min-w-0 w-full', rootClassName)}
            className={cn(
              'min-w-0',
              hideNativeClear,
              filtering && 'pr-12',
              inputClassName,
            )}
            onChange={(event) => emit(event.target.value)}
            onKeyDown={(event) => event.stopPropagation()}
          />
          {filtering ? (
            <button
              type="button"
              className="absolute right-1 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center text-foreground"
              aria-label={closeLabel}
              disabled={disabled}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => reset(true, desktopInputRef.current)}
            >
              <X className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
      )}
      <div
        className={cn(
          'sm:hidden',
          // Yield to the buttons beside it. The query ellipsizes first.
          filtering
            ? cn(
                'shrink',
                compact
                  ? 'min-w-[3.5rem] max-w-[min(100%,8rem)]'
                  : 'min-w-[5rem] max-w-[min(100%,11rem)]',
              )
            : 'shrink-0',
        )}
      >
        <div
          className={cn(
            'flex items-center border border-border disabled:opacity-50',
            compact ? 'h-6' : 'h-10',
            filtering
              ? 'w-full min-w-0 overflow-hidden bg-foreground text-background'
              : 'bg-neutral-1 text-foreground',
            !filtering && (compact ? 'w-6' : 'w-10'),
          )}
        >
          <button
            type="button"
            disabled={disabled}
            className={cn(
              'flex h-full min-w-0 items-center justify-center disabled:cursor-not-allowed',
              filtering ? 'flex-1 gap-1.5 px-2' : 'w-full',
            )}
            aria-label={filtering ? `${ariaLabel}: ${text}` : ariaLabel}
            aria-expanded={open}
            onClick={openField}
          >
            <SearchIcon
              className={cn('shrink-0', compact ? 'size-3.5' : 'size-4')}
              aria-hidden
            />
            {filtering ? (
              <span className="min-w-0 truncate text-1 font-medium">
                {text}
              </span>
            ) : null}
          </button>
          {filtering ? (
            <button
              type="button"
              className={cn(
                'flex h-full shrink-0 items-center justify-center',
                compact ? 'w-5' : 'w-8',
              )}
              aria-label={closeLabel}
              disabled={disabled}
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
              onClick={(event) => {
                event.stopPropagation();
                reset(false);
              }}
            >
              <X className={compact ? 'size-3' : 'size-4'} aria-hidden />
            </button>
          ) : null}
        </div>
        {open ? (
          <div
            ref={overlayRef}
            data-toolbar-search-overlay=""
            className="absolute inset-y-0 left-0 z-20 flex min-w-0 items-center overflow-hidden bg-page-background transition-[width] duration-200 ease-out motion-reduce:transition-none"
            style={{ width: grown ? '100%' : compact ? '1.5rem' : '2.5rem' }}
            onBlur={(event) => {
              const next = event.relatedTarget;
              if (next instanceof Node && event.currentTarget.contains(next)) {
                return;
              }
              // The opening tap can blur the field once before the keyboard
              // settles. A real move to another control still closes it.
              if (next == null && Date.now() - openedAtRef.current < 400) {
                return;
              }
              setOpen(false);
            }}
          >
            <div
              className={cn(
                'relative flex w-full min-w-full items-center',
                compact ? 'h-6' : 'h-10',
              )}
            >
              <Input
                ref={inputRef}
                type="search"
                value={text}
                disabled={disabled}
                placeholder={placeholder}
                aria-label={ariaLabel}
                leftIcon={
                  <SearchIcon
                    className={iconClassName}
                    size="16px"
                    data-space-search-icon=""
                  />
                }
                rootClassName={cn(
                  'min-w-0 w-full',
                  compact && 'min-h-6',
                  rootClassName,
                )}
                className={cn(
                  'min-w-0 pr-12',
                  hideNativeClear,
                  compact && 'h-6 min-h-6 py-0 pr-8',
                  inputClassName,
                )}
                onChange={(event) => emit(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === 'Escape') setOpen(false);
                }}
              />
              <button
                type="button"
                className={cn(
                  'absolute right-1 z-10 flex items-center justify-center text-foreground',
                  compact ? 'h-5 w-5' : 'h-8 w-8',
                )}
                aria-label={closeLabel}
                disabled={disabled}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (text.trim()) reset(true);
                  else setOpen(false);
                }}
              >
                <X className={compact ? 'size-3' : 'size-4'} aria-hidden />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
