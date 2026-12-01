'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Gauge, Info } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@hypha-platform/ui-utils';

import {
  announceCallMenuOpen,
  onOtherCallMenuOpen,
} from './call-menu-exclusive';
import { callMenuRowClass } from './call-menu-row';
import { useShareQualityPicker } from './call-share-quality-store';
import {
  callToolbarPopoverPositionClass,
  type CallToolbarPopoverSide,
} from './call-toolbar-popover';

/**
 * Receive-quality picker for a remote screenshare (#2742), in the call toolbar so it can be used in
 * the dock, the full view and the Document PiP alike. Renders nothing unless a remote share tile
 * has published its options.
 */
export function HumanChatPanelCallShareQualityMenu({
  triggerClassName,
  iconClassName,
  iconStrokeWidth,
  pip = false,
  dark = false,
  side = 'top',
}: {
  triggerClassName?: string;
  iconClassName?: string;
  iconStrokeWidth?: number;
  /** Document PiP density: the popover is fixed above the toolbar. */
  pip?: boolean;
  /** Floating bar (dark toolbar). */
  dark?: boolean;
  /** Side the menu opens on (into the call). */
  side?: CallToolbarPopoverSide;
}) {
  const t = useTranslations('HumanChatPanel');
  const picker = useShareQualityPicker();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const closeAndFocusTrigger = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const menuItems = (): HTMLButtonElement[] =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"]',
      ) ?? [],
    );

  // Menu-button pattern: focus moves into the menu on open (the checked item, else the first).
  useEffect(() => {
    if (!open) return;
    const items = menuItems();
    const checked = items.find(
      (item) => item.getAttribute('aria-checked') === 'true',
    );
    (checked ?? items[0])?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const doc = rootRef.current?.ownerDocument;
    if (!doc) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAndFocusTrigger();
    };
    /** Capture: the bar stops `pointerdown` from bubbling (see the layout picker). */
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown);
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  /** One menu at a time (see `call-menu-exclusive.ts`). */
  useEffect(() => {
    const doc = rootRef.current?.ownerDocument;
    if (open) announceCallMenuOpen(doc, 'quality');
    return onOtherCallMenuOpen(doc, 'quality', () => setOpen(false));
  }, [open]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    const items = menuItems();
    if (items.length === 0) return;
    const index = items.findIndex(
      (item) => item === item.ownerDocument.activeElement,
    );
    let next: number | undefined;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp')
      next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    items[next]?.focus();
  };

  useEffect(() => {
    if (!picker) setOpen(false);
  }, [picker]);

  if (!picker || picker.options.length < 2) return null;

  const selected = picker.options.find((o) => o.id === picker.selectedId);
  const currentLabel =
    selected?.kind === 'layer' ? selected.label : t('callShareQualityAuto');

  return (
    <div className="relative" ref={rootRef} data-call-interactive="true">
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName}
        title={`${t('callShareQualityPicker')}: ${currentLabel}`}
        aria-label={`${t('callShareQualityPicker')}: ${currentLabel}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Gauge className={iconClassName} strokeWidth={iconStrokeWidth} />
      </button>
      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('callShareQualityPicker')}
          onKeyDown={onMenuKeyDown}
          onPointerDown={(event) => event.stopPropagation()}
          className={cn(
            'z-[70] rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
            callToolbarPopoverPositionClass({ side, align: 'center', pip }),
            pip ? 'w-[calc(100dvw-1rem)] max-w-52' : 'min-w-48',
            dark && 'border-zinc-700 bg-zinc-900 text-white',
          )}
        >
          <p className="px-2 py-1.5 text-sm font-semibold">
            {t('callShareQualityPicker')}
          </p>
          {picker.options.map((option) => {
            const unavailable = option.kind === 'layer' && option.needsResize;
            const isSelected = option.id === picker.selectedId;
            return (
              <button
                key={option.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                // aria-disabled (not disabled) keeps the hint reachable by hover and keyboard.
                aria-disabled={unavailable || undefined}
                title={
                  unavailable ? t('callShareQualityUnavailable') : undefined
                }
                onClick={() => {
                  if (unavailable) return;
                  picker.select(option);
                  closeAndFocusTrigger();
                }}
                className={cn(
                  callMenuRowClass({ selected: isSelected, dark }),
                  unavailable &&
                    'cursor-not-allowed opacity-50 hover:bg-transparent',
                )}
              >
                <span className="flex items-center gap-1.5">
                  {option.kind === 'auto'
                    ? t('callShareQualityAuto')
                    : option.label}
                  {unavailable ? (
                    <Info className="h-3 w-3 opacity-80" aria-hidden />
                  ) : null}
                  {unavailable ? (
                    <span className="sr-only">
                      {t('callShareQualityUnavailable')}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
