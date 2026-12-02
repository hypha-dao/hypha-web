'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import type {
  CallCameraLayoutId,
  CallShareLayoutId,
} from './call-layout-solver';
import {
  callCameraLayoutIds,
  callShareLayoutIds,
  type CallLayoutScope,
} from './call-layout-choice';
import {
  announceCallMenuOpen,
  onOtherCallMenuOpen,
} from './call-menu-exclusive';
import { callMenuRowStateClass } from './call-menu-row';
import { callToolbarPopoverPositionClass } from './call-toolbar-popover';

type GlyphId = CallCameraLayoutId | CallShareLayoutId;

type LabelKey =
  | 'callLayoutAuto'
  | 'callLayoutGrid'
  | 'callLayoutSpeaker'
  | 'callLayoutSidebar'
  | 'callLayoutFocus'
  | 'callLayoutMycelium'
  | 'callLayoutSideBySide'
  | 'callLayoutFilmstrip'
  | 'callLayoutSpeakerOnTop';

const LABEL: Record<GlyphId, LabelKey> = {
  auto: 'callLayoutAuto',
  grid: 'callLayoutGrid',
  speaker: 'callLayoutSpeaker',
  sidebar: 'callLayoutSidebar',
  focus: 'callLayoutFocus',
  mycelium: 'callLayoutMycelium',
  shareSide: 'callLayoutSideBySide',
  shareStrip: 'callLayoutFilmstrip',
  shareSpeaker: 'callLayoutSpeakerOnTop',
};

/** [x, y, w, h] in a 20 x 14 box. People are filled; a screen share is an outline. */
type Box = readonly [number, number, number, number];
const PEOPLE: Record<GlyphId, readonly Box[]> = {
  auto: [
    [1, 1, 8.5, 5.5],
    [10.5, 1, 8.5, 5.5],
    [5.75, 7.5, 8.5, 5.5],
  ],
  grid: [
    [1, 1, 8.5, 5.5],
    [10.5, 1, 8.5, 5.5],
    [1, 7.5, 8.5, 5.5],
    [10.5, 7.5, 8.5, 5.5],
  ],
  speaker: [
    [1, 1, 18, 8.5],
    [1, 10.5, 5.3, 2.5],
    [7.35, 10.5, 5.3, 2.5],
    [13.7, 10.5, 5.3, 2.5],
  ],
  sidebar: [
    [1, 1, 13, 12],
    [15, 1, 4, 3.3],
    [15, 5.35, 4, 3.3],
    [15, 9.7, 4, 3.3],
  ],
  focus: [[1, 1, 18, 12]],
  mycelium: [],
  shareSide: [
    [14, 1, 5, 3.6],
    [14, 5.2, 5, 3.6],
    [14, 9.4, 5, 3.6],
  ],
  shareStrip: [
    [1, 10.5, 5.3, 2.5],
    [7.35, 10.5, 5.3, 2.5],
    [13.7, 10.5, 5.3, 2.5],
  ],
  shareSpeaker: [[6.5, 1, 7, 3.5]],
};
const SHARE: Partial<Record<GlyphId, Box>> = {
  shareSide: [1.5, 1.5, 11, 11],
  shareStrip: [1.5, 1.5, 17, 7.5],
  shareSpeaker: [1.5, 6, 17, 6.5],
};

/** A small drawn picture of a layout (decorative: the label carries the meaning). */
export function CallLayoutGlyph({
  id,
  className,
}: {
  id: GlyphId;
  className?: string;
}) {
  const share = SHARE[id];
  return (
    <svg
      viewBox="0 0 20 14"
      width="20"
      height="14"
      className={className}
      aria-hidden
      focusable="false"
    >
      {share ? (
        <rect
          x={share[0]}
          y={share[1]}
          width={share[2]}
          height={share[3]}
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
      ) : null}
      {PEOPLE[id].map(([x, y, w, h]) => (
        <rect
          key={`${x}-${y}`}
          x={x}
          y={y}
          width={w}
          height={h}
          fill="currentColor"
          opacity={id === 'auto' ? 0.55 : 0.85}
        />
      ))}
      {id === 'auto' ? (
        <path
          d="M10 4.2 L11 6.2 L13 7 L11 7.8 L10 9.8 L9 7.8 L7 7 L9 6.2 Z"
          fill="currentColor"
        />
      ) : null}
      {id === 'mycelium' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1">
          <path d="M4 10 C7 7, 8 5, 10 3.5 M10 3.5 C12 6, 13 8, 16 10.5 M4 10 C8 11.5, 12 11.5, 16 10.5" />
          <circle cx="4" cy="10" r="2" fill="currentColor" />
          <circle cx="10" cy="3.5" r="2" fill="currentColor" />
          <circle cx="16" cy="10.5" r="2" fill="currentColor" />
        </g>
      ) : null}
    </svg>
  );
}

type MenuSide = 'top' | 'bottom' | 'left' | 'right';

type HumanChatPanelCallLayoutMenuProps = (
  | {
      mode: 'camera';
      value: CallCameraLayoutId;
      onValueChange: (id: CallCameraLayoutId) => void;
    }
  | {
      mode: 'share';
      value: CallShareLayoutId;
      onValueChange: (id: CallShareLayoutId) => void;
    }
) & {
  /** `compact` (dock, PiP, phone): the short list; `large` (default): every layout. */
  scope?: CallLayoutScope;
  className?: string;
  /** The call bar's button look (round glyph on dark glass). */
  triggerClassName?: string;
  /** Side the menu opens on: into the call, away from the bar's edge. */
  side?: MenuSide;
  /** In the Document PiP window: the menu is fixed to the window (it never passes its edge). */
  pip?: boolean;
};

const FALLBACK_TRIGGER_CLASS =
  'inline-flex h-[28px] w-[28px] shrink-0 items-center justify-center border border-white/12 bg-black/45 text-white hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70';

/**
 * Layout picker of the call (#2597), for every member, in every window but the own-share panel:
 * the camera layouts without a screen share, the share layouts with one; the short list in the
 * dock, the PiP and on a phone (`scope="compact"`).
 *
 * Its own menu (not a portalled Radix menu): it renders inside the bar, so it lives in the window
 * the call is in (the dock host moves into the PiP window; a portal would open in the page), the
 * surface clamps it into the call like the other bar menus, and in the PiP it is fixed to the
 * window.
 */
export function HumanChatPanelCallLayoutMenu(
  props: HumanChatPanelCallLayoutMenuProps,
) {
  const t = useTranslations('HumanChatPanel');
  const scope = props.scope ?? 'large';
  const ids: readonly GlyphId[] =
    props.mode === 'camera'
      ? callCameraLayoutIds(scope)
      : callShareLayoutIds(scope);
  const select = (raw: GlyphId) => {
    if (props.mode === 'camera') {
      const id = callCameraLayoutIds(scope).find((entry) => entry === raw);
      if (id) props.onValueChange(id);
    } else {
      const id = callShareLayoutIds(scope).find((entry) => entry === raw);
      if (id) props.onValueChange(id);
    }
  };
  const label = t(LABEL[props.value]);
  const side = props.side ?? 'top';

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  /** Opened from the keyboard: focus moves into the menu (menu-button pattern). */
  const focusMenuOnOpenRef = useRef(false);

  const menuItems = (): HTMLButtonElement[] =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"]',
      ) ?? [],
    );
  /** Focus the chosen layout's row, or the first row. */
  const focusChosenItem = () => {
    const items = menuItems();
    const checked = items.find(
      (item) => item.getAttribute('aria-checked') === 'true',
    );
    (checked ?? items[0])?.focus();
  };
  const closeAndFocusTrigger = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open || !focusMenuOnOpenRef.current) return;
    focusMenuOnOpenRef.current = false;
    focusChosenItem();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    /** The document the bar is in (the page, or the PiP window). */
    const doc = rootRef.current?.ownerDocument;
    if (!doc) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      /** Esc closes the menu only: it must not also leave a tile focus (the stage's window listener). */
      event.stopPropagation();
      closeAndFocusTrigger();
    };
    /**
     * Capture phase: the bar stops `pointerdown` from bubbling, so a press on another bar button
     * never reached this listener and the picker stayed open beside the other menu.
     */
    doc.addEventListener('pointerdown', onDown, true);
    doc.addEventListener('keydown', onKey);
    return () => {
      doc.removeEventListener('pointerdown', onDown, true);
      doc.removeEventListener('keydown', onKey);
    };
  }, [open]);

  /** One menu at a time: another menu opening (also from the keyboard) closes this one. */
  useEffect(() => {
    if (open) announceCallMenuOpen('layout');
    return onOtherCallMenuOpen('layout', () => setOpen(false));
  }, [open]);

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key !== 'Enter' &&
      event.key !== ' ' &&
      event.key !== 'ArrowDown'
    ) {
      return;
    }
    event.preventDefault();
    /** Already open (a click left focus on the trigger): `open` does not change, focus now. */
    if (open) {
      focusChosenItem();
      return;
    }
    focusMenuOnOpenRef.current = true;
    setOpen(true);
  };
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
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      next = (index + 1) % items.length;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      next = (index - 1 + items.length) % items.length;
    } else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    items[next]?.focus();
  };

  const compactMenu = scope === 'compact';
  return (
    <div
      ref={rootRef}
      className={cn('relative flex shrink-0', props.className)}
    >
      <button
        ref={triggerRef}
        type="button"
        data-no-dock-drag
        data-call-layout-picker=""
        aria-haspopup="menu"
        aria-expanded={open}
        className={props.triggerClassName ?? FALLBACK_TRIGGER_CLASS}
        title={t('callLayoutPickerLabel')}
        aria-label={`${t('callLayoutPickerLabel')}: ${label}`}
        onKeyDown={onTriggerKeyDown}
        onClick={() => setOpen((value) => !value)}
      >
        <CallLayoutGlyph id={props.value} className="h-3.5 w-5" />
      </button>
      {open ? (
        <div
          ref={menuRef}
          role="menu"
          data-call-layout-menu=""
          aria-label={t('callLayoutPickerLabel')}
          onKeyDown={onMenuKeyDown}
          className={cn(
            'z-[70] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 px-1 py-1 text-white shadow-xl',
            compactMenu ? 'min-w-[11rem]' : 'min-w-[14rem]',
            /** Never taller than the call (PiP: the window). */
            props.pip
              ? 'max-h-[calc(100vh-72px)]'
              : 'max-h-[var(--hypha-call-menu-max-h,70vh)]',
            callToolbarPopoverPositionClass({
              side,
              align: 'end',
              pip: props.pip,
            }),
          )}
        >
          <p
            className={cn(
              'px-2 font-semibold text-white/80',
              compactMenu ? 'py-1 text-[11px]' : 'py-1.5 text-xs',
            )}
          >
            {t('callLayoutPickerLabel')}
          </p>
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={id === props.value}
              data-call-layout-option={id}
              onClick={() => {
                /** Picking the current layout again still counts: it leaves a tile focus. */
                closeAndFocusTrigger();
                select(id);
              }}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg px-2 text-left transition-colors focus-visible:outline-none motion-reduce:transition-none',
                callMenuRowStateClass({
                  selected: id === props.value,
                  dark: true,
                }),
                compactMenu ? 'py-1 text-xs' : 'py-1.5 text-sm',
              )}
            >
              <span className="inline-flex items-center gap-2">
                <CallLayoutGlyph id={id} className="h-3.5 w-5 shrink-0" />
                {t(LABEL[id])}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
