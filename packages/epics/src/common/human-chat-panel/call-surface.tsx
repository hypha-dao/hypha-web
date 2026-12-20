'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { GripHorizontal, GripVertical } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import {
  announceCallMenuOpen,
  onOtherCallMenuOpen,
} from './call-menu-exclusive';
import { callMenuRowStateClass } from './call-menu-row';
import { HumanChatPanelCallStage } from './human-chat-panel-call-stage';
import {
  HumanChatPanelInCallControls,
  type CallFloatingControlsLayout,
} from './human-chat-panel-in-call-controls';
import {
  CALL_CHROME_AUTO_HIDE_MS,
  allowedCallControlsPlacements,
  callControlsButtonPx,
  callControlsPopoverSide,
  canAutoHideCallChrome,
  effectiveCallControlsPlacement,
  snapCallControlsPlacement,
  type CallControlsPlacement,
  type CallRect,
  type CallSurfaceMode,
} from './call-surface-chrome';
import {
  callToolbarPopoverPositionClass,
  callToolbarPopoverShift,
} from './call-toolbar-popover';

type StageProps = ComponentProps<typeof HumanChatPanelCallStage>;
type ControlsProps = ComponentProps<typeof HumanChatPanelInCallControls>;

/** What the surface decides itself from its mode. */
type SurfaceOwnedStageProps =
  | 'layout'
  | 'panelFlush'
  | 'fullViewOpen'
  | 'isDocumentPipOpen'
  | 'chromeObstacles'
  | 'reservedInsets';

export type CallSurfaceStageProps = Omit<StageProps, SurfaceOwnedStageProps>;
export type CallSurfaceControlsProps = Omit<
  ControlsProps,
  'variant' | 'floating'
>;

export type CallSurfaceProps = {
  mode: CallSurfaceMode;
  /** The own-share panel shown in the Document PiP window (32 px buttons, fixed menus). */
  inPip?: boolean;
  coarsePointer: boolean;
  stage: CallSurfaceStageProps;
  /** Replaces the stage (e.g. the recording is being saved after the call). */
  stageOverride?: ReactNode;
  /**
   * The dock: clicks on the stage do nothing, except the tile controls and the tile itself (a
   * click focuses it). The dock moves by its header zone, not by the stage.
   */
  lockStagePointer?: boolean;
  header?: ReactNode;
  /** Alerts and notices, under the header. */
  banners?: ReactNode;
  /**
   * #2862: the notice slot. Sits where the banners do but is not part of the auto-hiding chrome
   * (D10): it stays visible when the controls fade. Render it always (it holds the live regions);
   * `noticesActive` says whether a card is on screen.
   */
  notices?: ReactNode;
  noticesActive?: boolean;
  /** #2862 D6: the persistent recording mark, top centre; it stays when the controls fade. */
  topChips?: ReactNode;
  controls: CallSurfaceControlsProps | null;
  /** The layout picker (every window but the own-share panel), shown in the bar's share group. */
  layoutControl?: (input: {
    triggerClassName: string;
    side: CallControlsPlacement;
    /** PiP: menus are fixed to the window. */
    pip: boolean;
  }) => ReactNode;
  /** The member's stored edge; the mode may not allow it (then the bottom edge). */
  placement: CallControlsPlacement;
  onPlacementChange?: (placement: CallControlsPlacement) => void;
  /** Something needs an answer: the chrome does not hide. */
  holdChromeVisible?: boolean;
  /**
   * Bring the hidden chrome back and restart the hide timer whenever this value changes (#2863:
   * the own connection status changed). Not on the first render; no effect where the chrome never
   * hides (phone, touch, the own-share panel).
   */
  wakeKey?: number;
  /** Room kept free on the right for a side panel (0 today). */
  reservedRight?: number;
  /** Drawn in the reserved room (the preview marks it). */
  reservedContent?: ReactNode;
  /** Own-share panel: the measured height of its header and bar, to size the panel. */
  onChromeHeightChange?: (px: number) => void;
};

/** Same edges as a rect list (whole px), so a re-measure that changes nothing re-renders nothing. */
function sameRects(a: readonly CallRect[], b: readonly CallRect[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (r, i) =>
        r.x === b[i]!.x &&
        r.y === b[i]!.y &&
        r.w === b[i]!.w &&
        r.h === b[i]!.h,
    )
  );
}

function rectIn(el: Element | null, base: DOMRect): CallRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return {
    x: Math.round(r.left - base.left),
    y: Math.round(r.top - base.top),
    w: Math.round(r.width),
    h: Math.round(r.height),
  };
}

const FLOATING_BUTTON_CLASS: Record<32 | 36 | 40 | 44, string> = {
  32: 'h-[32px] w-[32px] min-h-[32px] min-w-[32px]',
  36: 'h-[36px] w-[36px] min-h-[36px] min-w-[36px]',
  40: 'h-[40px] w-[40px] min-h-[40px] min-w-[40px]',
  44: 'h-[44px] w-[44px] min-h-[44px] min-w-[44px]',
};

/** A round glyph button on the bar's dark glass (layout picker). */
export function callFloatingButtonClass(px: 32 | 36 | 40 | 44): string {
  return cn(
    FLOATING_BUTTON_CLASS[px],
    'box-border inline-flex shrink-0 items-center justify-center rounded-full border border-transparent p-0 text-white transition-colors hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 aria-expanded:bg-white/16 data-[state=open]:bg-white/16 motion-reduce:transition-none',
  );
}

const EDGE_LABEL: Record<CallControlsPlacement, string> = {
  bottom: 'callControlsPlacementBottom',
  top: 'callControlsPlacementTop',
  left: 'callControlsPlacementLeft',
  right: 'callControlsPlacementRight',
};

/**
 * The grip of the floating bar: drag it to an edge, or open it (click, Enter) for the same choice
 * as a menu (the keyboard path).
 */
function CallControlsGrip({
  vertical,
  placement,
  allowed,
  popoverSide,
  pip,
  onDragTo,
  onPreview,
  onCancel,
  onChoose,
}: {
  vertical: boolean;
  placement: CallControlsPlacement;
  allowed: readonly CallControlsPlacement[];
  popoverSide: CallControlsPlacement;
  pip: boolean;
  /** Pointer position (client coordinates) at the end of a drag. */
  onDragTo: (clientX: number, clientY: number) => void;
  /** While dragging: the edge it would snap to (null when the drag ends). */
  onPreview: (clientX: number, clientY: number) => void;
  /** The drag was cancelled (pointercancel): clear the preview, change nothing. */
  onCancel: () => void;
  onChoose: (placement: CallControlsPlacement) => void;
}) {
  const t = useTranslations('HumanChatPanel');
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
  const closeAndFocusTrigger = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const focusChosenItem = () => {
    const items = menuItems();
    const checked = items.find(
      (item) => item.getAttribute('aria-checked') === 'true',
    );
    (checked ?? items[0])?.focus();
  };
  useEffect(() => {
    if (!open || !focusMenuOnOpenRef.current) return;
    focusMenuOnOpenRef.current = false;
    focusChosenItem();
  }, [open]);
  const dragRef = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  /** A drag ends with a click event: that click must not open the menu. */
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const doc = rootRef.current?.ownerDocument;
    if (!doc) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAndFocusTrigger();
    };
    /** Capture: the bar stops `pointerdown` from bubbling (see the layout picker). */
    doc.addEventListener('pointerdown', onDown, true);
    doc.addEventListener('keydown', onKey);
    return () => {
      doc.removeEventListener('pointerdown', onDown, true);
      doc.removeEventListener('keydown', onKey);
    };
  }, [open]);
  useEffect(() => {
    if (open) announceCallMenuOpen('placement');
    return onOtherCallMenuOpen('placement', () => setOpen(false));
  }, [open]);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    if (
      !drag.moved &&
      Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6
    ) {
      return;
    }
    drag.moved = true;
    onPreview(event.clientX, event.clientY);
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) {
      suppressClickRef.current = true;
      onDragTo(event.clientX, event.clientY);
    }
  };
  /** A cancelled gesture (scroll takeover, lost capture) is not a drop and no click follows. */
  const onPointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) onCancel();
  };
  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    /** Already open (a click opened it): focus moves in now; no flag left for a later open. */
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

  const Icon = vertical ? GripHorizontal : GripVertical;
  return (
    <div ref={rootRef} className="relative flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-call-controls-grip=""
        data-no-dock-drag
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('callControlsMoveLabel')}
        title={t('callControlsMoveLabel')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onKeyDown={onTriggerKeyDown}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          setOpen((value) => !value);
        }}
        className={cn(
          'inline-flex cursor-grab touch-none items-center justify-center text-white/55 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:cursor-grabbing motion-reduce:transition-none',
          vertical ? 'h-[14px] w-full' : 'h-full w-[14px]',
        )}
      >
        <Icon className="h-[14px] w-[14px]" strokeWidth={1.75} aria-hidden />
      </button>
      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('callControlsMoveLabel')}
          onKeyDown={onMenuKeyDown}
          className={cn(
            'z-[70] min-w-40 rounded-xl border border-zinc-700 bg-zinc-900 px-1 py-1 text-white shadow-xl',
            callToolbarPopoverPositionClass({
              side: popoverSide,
              align: 'start',
              pip,
            }),
          )}
        >
          <p className="px-2 py-1.5 text-xs font-semibold text-white/80">
            {t('callControlsMoveLabel')}
          </p>
          {allowed.map((edge) => (
            <button
              key={edge}
              type="button"
              role="menuitemradio"
              aria-checked={edge === placement}
              onClick={() => {
                closeAndFocusTrigger();
                onChoose(edge);
              }}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors focus-visible:outline-none',
                callMenuRowStateClass({
                  selected: edge === placement,
                  dark: true,
                }),
              )}
            >
              {t(EDGE_LABEL[edge])}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The call, as one surface (#2597 Step C): the stage fills it, and the header, the notices and
 * the controls float over it on translucent glass. The dock overlay and the local preview both
 * render this; it knows nothing of the dock (geometry, PiP window, call context).
 *
 * - The bar sits on one edge (`placement`): any edge in the large views, top or bottom in the
 *   dock and the PiP, bottom on a phone. Its grip drags it to an edge; the grip's menu does the
 *   same from the keyboard.
 * - The chrome reserves no room: tiles use the whole canvas, the header (a title chip and a
 *   window-tools group) and the bar float over them on glass.
 * - On a fine pointer (large views, dock, PiP) the chrome fades after 3 s without pointer or
 *   keys, never while a menu is open, focus or the pointer is inside it, or something needs an
 *   answer. Phones and touch screens never hide it.
 * - Tile labels under the chrome move out of its way (the stage gets the chrome's rects).
 * - The own-share panel (`sharePanel`) keeps its header and bar in flow, measured.
 */
/**
 * The notices sit just under the header (z-30): the own-status reasons card opens from the
 * header on hover and must be drawn over a notice that appeared by itself.
 */
const NOTICE_LAYER = 25;

export function CallSurface({
  mode,
  inPip = false,
  coarsePointer,
  stage,
  stageOverride,
  lockStagePointer = false,
  header,
  banners,
  notices,
  noticesActive = false,
  topChips,
  controls,
  layoutControl,
  placement: storedPlacement,
  onPlacementChange,
  holdChromeVisible = false,
  wakeKey,
  reservedRight = 0,
  reservedContent,
  onChromeHeightChange,
}: CallSurfaceProps) {
  const inFlowChrome = mode === 'sharePanel';
  const isLarge = mode === 'max' || mode === 'fullscreen';
  const placement = inFlowChrome
    ? 'bottom'
    : effectiveCallControlsPlacement(storedPlacement, mode);
  const allowed = allowedCallControlsPlacements(mode);
  const vertical = placement === 'left' || placement === 'right';
  const popoverSide = callControlsPopoverSide(placement);
  const buttonPx = callControlsButtonPx({ mode, coarsePointer, inPip }) as
    | 32
    | 36
    | 40
    | 44;
  const pipMenus = mode === 'pip' || inPip;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const bannersRef = useRef<HTMLDivElement | null>(null);
  const noticesRef = useRef<HTMLDivElement | null>(null);
  const recordingRef = useRef<HTMLDivElement | null>(null);
  /** The recording chip's height (with its touch target): the notice slot starts below it. */
  const [recordingHeight, setRecordingHeight] = useState(0);
  const barWrapRef = useRef<HTMLDivElement | null>(null);
  /** The settings drawer's room on the right edge: the controls draw the drawer into it. */
  const drawerHostRef = useRef<HTMLDivElement | null>(null);
  const [drawerHost, setDrawerHost] = useState<HTMLDivElement | null>(null);
  const setDrawerHostNode = useCallback((node: HTMLDivElement | null) => {
    drawerHostRef.current = node;
    setDrawerHost(node);
  }, []);

  const [area, setArea] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [headerHeight, setHeaderHeight] = useState(0);
  /** The banners under the header: the notice slot starts below them. */
  const [bannersHeight, setBannersHeight] = useState(0);
  /** Horizontal extent of the floating header pieces: title (start) and window tools (end). */
  const [headerSpan, setHeaderSpan] = useState<{
    startRight: number;
    endLeft: number | null;
  }>({ startRight: 0, endLeft: null });
  const [obstacles, setObstacles] = useState<CallRect[]>([]);
  /** The notice card: an obstacle even while the chrome is hidden (it does not fade, D10). */
  /** The open settings drawer's width on the right edge: the notice keeps clear of it. */
  const [drawerReserve, setDrawerReserve] = useState(0);
  const [noticeRect, setNoticeRect] = useState<CallRect | null>(null);
  /** The floating bar's own size (kept while it is faded out). */
  const [barSize, setBarSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const [chromeVisible, setChromeVisible] = useState(true);
  const [dropEdge, setDropEdge] = useState<CallControlsPlacement | null>(null);
  /** The chrome part under the pointer (it may unmount there, without a pointerleave). */
  const pointerOnChromeRef = useRef<Element | null>(null);
  /** Focus left behind by a mouse click does not keep the chrome up; keyboard focus does. */
  const lastInputKeyboardRef = useRef(true);
  const hideTimerRef = useRef<number | undefined>(undefined);

  const hasHeader = Boolean(header);
  const hasBanners = Boolean(banners);
  const hasControls = Boolean(controls);
  const hasRecordingChip = Boolean(topChips);

  /** Chrome rects in canvas coordinates: what tile labels move away from. */
  const measure = useCallback(() => {
    const areaEl = areaRef.current;
    if (!areaEl) return;
    const base = areaEl.getBoundingClientRect();
    setArea((prev) =>
      prev.w === Math.round(base.width) && prev.h === Math.round(base.height)
        ? prev
        : { w: Math.round(base.width), h: Math.round(base.height) },
    );
    const headerRect = rectIn(headerRef.current, base);
    setHeaderHeight((prev) => {
      const next = inFlowChrome ? 0 : headerRect?.h ?? 0;
      return prev === next ? prev : next;
    });
    if (inFlowChrome) {
      setObstacles((prev) => (prev.length === 0 ? prev : []));
      setNoticeRect(null);
      const root = rootRef.current;
      if (root && onChromeHeightChange) {
        const chrome = Math.round(
          root.getBoundingClientRect().height - base.height,
        );
        onChromeHeightChange(Math.max(0, chrome));
      }
      return;
    }
    const nextRecordingHeight = Math.round(
      recordingRef.current?.offsetHeight ?? 0,
    );
    setRecordingHeight((prev) =>
      prev === nextRecordingHeight ? prev : nextRecordingHeight,
    );
    const nextBannersHeight = Math.round(bannersRef.current?.offsetHeight ?? 0);
    setBannersHeight((prev) =>
      prev === nextBannersHeight ? prev : nextBannersHeight,
    );
    const bar = barWrapRef.current?.querySelector('[data-call-controls-bar]');
    /** A faded bar is still in the DOM (its size is kept, nothing jumps). */
    const w = bar ? Math.round((bar as HTMLElement).offsetWidth) : 0;
    const h = bar ? Math.round((bar as HTMLElement).offsetHeight) : 0;
    setBarSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    /**
     * The header floats as separate glass pieces: only they cover the tiles (not the empty zone
     * between them), so only they are obstacles.
     */
    const pieces = Array.from(
      headerRef.current?.querySelectorAll('[data-call-surface-glass]') ?? [],
    ).flatMap((el) => {
      const rect = rectIn(el, base);
      return rect
        ? [{ role: el.getAttribute('data-call-surface-glass'), rect }]
        : [];
    });
    const startRight = Math.max(
      0,
      ...pieces
        .filter((piece) => piece.role !== 'tools')
        .map((piece) => piece.rect.x + piece.rect.w),
    );
    const tools = pieces.find((piece) => piece.role === 'tools');
    const endLeft = tools ? tools.rect.x : null;
    setHeaderSpan((prev) =>
      prev.startRight === startRight && prev.endLeft === endLeft
        ? prev
        : { startRight, endLeft },
    );
    const next = [
      ...(pieces.length > 0
        ? pieces.map((piece) => piece.rect)
        : headerRect
        ? [headerRect]
        : []),
      rectIn(bannersRef.current, base),
      rectIn(bar ?? null, base),
      rectIn(
        drawerHostRef.current?.querySelector('[data-call-settings-drawer]') ??
          null,
        base,
      ),
    ].filter((rect): rect is CallRect => rect !== null);
    setObstacles((prev) => (sameRects(prev, next) ? prev : next));
    const drawerRect = rectIn(
      drawerHostRef.current?.querySelector('[data-call-settings-drawer]') ??
        null,
      base,
    );
    const reserve = drawerRect
      ? Math.max(0, Math.round(base.width - drawerRect.x))
      : 0;
    setDrawerReserve((prev) => (prev === reserve ? prev : reserve));
    /** The card only (56-92 % wide), not the full-width slot around it. */
    const card = noticesActive
      ? rectIn(
          noticesRef.current?.querySelector('[data-call-notice]') ?? null,
          base,
        )
      : null;
    setNoticeRect((prev) =>
      prev === card || (prev && card && sameRects([prev], [card]))
        ? prev
        : card,
    );
  }, [inFlowChrome, onChromeHeightChange, noticesActive]);

  useLayoutEffect(() => {
    measure();
    const view = rootRef.current?.ownerDocument.defaultView;
    const Observer =
      (view as (Window & typeof globalThis) | null | undefined)
        ?.ResizeObserver ??
      (typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined);
    if (!Observer) return;
    const observer = new Observer(() => measure());
    for (const el of [
      rootRef.current,
      areaRef.current,
      headerRef.current,
      bannersRef.current,
      noticesRef.current,
      recordingRef.current,
      barWrapRef.current,
      barWrapRef.current?.querySelector('[data-call-controls-bar]') ?? null,
      drawerHostRef.current,
      ...Array.from(
        headerRef.current?.querySelectorAll('[data-call-surface-glass]') ?? [],
      ),
    ]) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
    // The chrome nodes come and go with these; their content is watched by the observer.
    // `inPip`: the host changed window, the old window's observer is dead.
  }, [
    measure,
    placement,
    mode,
    inPip,
    hasHeader,
    hasBanners,
    hasControls,
    drawerHost,
    hasRecordingChip,
  ]);

  /**
   * A bar menu that would be cut by the call is moved back inside it, along the bar: down/up
   * beside a side bar, sideways above or below a horizontal one (a narrow phone surface). A menu
   * that fits keeps its alignment. The PiP fixes its menus to the window instead.
   */
  const clampMenus = !pipMenus;
  useLayoutEffect(() => {
    const wrap = barWrapRef.current;
    const drawer = drawerHost;
    const view = (wrap ?? drawer)?.ownerDocument.defaultView as
      | (Window & typeof globalThis)
      | null
      | undefined;
    if (!clampMenus || !view?.MutationObserver) return;
    const targets = [
      ...(wrap ? [{ el: wrap, vertical }] : []),
      ...(drawer ? [{ el: drawer, vertical: true }] : []),
    ];
    const clamp = () => {
      const bounds = areaRef.current?.getBoundingClientRect();
      if (!bounds) return;
      for (const { el, vertical: alongY } of targets) {
        for (const menu of el.querySelectorAll<HTMLElement>('[role="menu"]')) {
          const prop = menuShiftProperty(menu, alongY);
          const rect = menu.getBoundingClientRect();
          const current = readMenuShift(menu, prop);
          const shift = alongY
            ? callToolbarPopoverShift(
                { top: rect.top - current, bottom: rect.bottom - current },
                { top: bounds.top + headerHeight, bottom: bounds.bottom },
              )
            : callToolbarPopoverShift(
                { top: rect.left - current, bottom: rect.right - current },
                { top: bounds.left, bottom: bounds.right - reservedRight },
              );
          if (shift !== current) writeMenuShift(menu, prop, shift);
        }
      }
    };
    clamp();
    const observer = new view.MutationObserver(clamp);
    for (const { el } of targets) {
      observer.observe(el, { childList: true, subtree: true });
    }
    return () => {
      observer.disconnect();
      for (const { el } of targets) {
        for (const menu of el.querySelectorAll<HTMLElement>('[role="menu"]')) {
          clearMenuShift(menu);
        }
      }
    };
  }, [
    clampMenus,
    vertical,
    hasControls,
    headerHeight,
    area,
    reservedRight,
    drawerHost,
  ]);

  /** Hidden chrome covers nothing: the labels go back down. */
  const shownObstacles = [
    ...(chromeVisible ? obstacles : []),
    ...(noticeRect ? [noticeRect] : []),
  ];

  /**
   * Auto-hide on a fine pointer in the large views, the dock and the PiP (faces stay visible in a
   * small window); never on a phone or a touch screen (see `canAutoHideCallChrome`).
   */
  const autoHideActive =
    (isLarge || mode === 'dock' || mode === 'pip') && !coarsePointer;
  const chromeContains = useCallback((node: Node | null) => {
    if (!node) return false;
    return Boolean(
      headerRef.current?.contains(node) ||
        bannersRef.current?.contains(node) ||
        noticesRef.current?.contains(node) ||
        barWrapRef.current?.contains(node) ||
        drawerHostRef.current?.contains(node),
    );
  }, []);
  const scheduleHide = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    if (!autoHideActive) return;
    hideTimerRef.current = window.setTimeout(function check() {
      const doc = rootRef.current?.ownerDocument;
      const menuOpen = Boolean(
        barWrapRef.current?.querySelector('[aria-expanded="true"]') ||
          /** The drawer's own toggle is expanded while open: only its menus count. */
          drawerHostRef.current?.querySelector(
            '[aria-haspopup][aria-expanded="true"]',
          ) ||
          headerRef.current?.querySelector('[aria-expanded="true"]'),
      );
      const hide = canAutoHideCallChrome({
        mode,
        coarsePointer,
        menuOpen,
        focusInside:
          lastInputKeyboardRef.current &&
          chromeContains(doc?.activeElement ?? null),
        pointerInside: Boolean(pointerOnChromeRef.current?.isConnected),
        holdVisible: holdChromeVisible,
      });
      if (hide) setChromeVisible(false);
      else
        hideTimerRef.current = window.setTimeout(
          check,
          CALL_CHROME_AUTO_HIDE_MS,
        );
    }, CALL_CHROME_AUTO_HIDE_MS);
  }, [autoHideActive, chromeContains, coarsePointer, holdChromeVisible, mode]);

  const wake = useCallback(() => {
    setChromeVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  /** An outside change (the own status) wakes the chrome, never the first render. */
  const wakeKeyRef = useRef(wakeKey);
  useEffect(() => {
    if (wakeKeyRef.current === wakeKey) return;
    wakeKeyRef.current = wakeKey;
    wake();
  }, [wakeKey, wake]);

  useEffect(() => {
    if (!autoHideActive) {
      window.clearTimeout(hideTimerRef.current);
      setChromeVisible(true);
      return;
    }
    wake();
    return () => window.clearTimeout(hideTimerRef.current);
  }, [autoHideActive, wake]);

  /** Any key (keyboard users) brings the chrome back. */
  useEffect(() => {
    if (!autoHideActive) return;
    const doc = rootRef.current?.ownerDocument;
    if (!doc) return;
    const onKey = () => {
      lastInputKeyboardRef.current = true;
      wake();
    };
    doc.addEventListener('keydown', onKey);
    return () => doc.removeEventListener('keydown', onKey);
  }, [autoHideActive, wake]);

  const edgeFromClient = (clientX: number, clientY: number) => {
    const rect = areaRef.current?.getBoundingClientRect();
    if (!rect) return placement;
    return snapCallControlsPlacement(
      { x: clientX - rect.left, y: clientY - rect.top },
      { width: rect.width, height: rect.height },
      allowed,
    );
  };
  const choosePlacement = (edge: CallControlsPlacement) => {
    setDropEdge(null);
    onPlacementChange?.(edge);
  };

  const showGrip =
    !inFlowChrome && allowed.length > 1 && Boolean(onPlacementChange);
  const availablePx = Math.max(
    0,
    vertical
      ? area.h - headerHeight - 16
      : area.w - reservedRight - (inFlowChrome ? 8 : 16),
  );
  const floating: CallFloatingControlsLayout = {
    orientation: vertical ? 'vertical' : 'horizontal',
    buttonPx,
    popoverSide,
    availablePx,
    pip: pipMenus,
    compact: !isLarge,
    drawerHost: inFlowChrome || !controls ? null : drawerHost,
    /** The picker sits in the drawer on the right edge: its menu opens to the left. */
    layoutSlot: layoutControl?.({
      triggerClassName: callFloatingButtonClass(buttonPx),
      side: inFlowChrome || !controls ? popoverSide : 'left',
      pip: pipMenus,
    }),
    gripSlot: showGrip ? (
      <CallControlsGrip
        vertical={vertical}
        placement={placement}
        allowed={allowed}
        popoverSide={popoverSide}
        pip={pipMenus}
        onPreview={(x, y) => setDropEdge(edgeFromClient(x, y))}
        onCancel={() => setDropEdge(null)}
        onDragTo={(x, y) => choosePlacement(edgeFromClient(x, y))}
        onChoose={choosePlacement}
      />
    ) : undefined,
  };

  const controlsNode = controls ? (
    <HumanChatPanelInCallControls
      {...controls}
      variant="floating"
      floating={floating}
    />
  ) : null;

  const hidden = !chromeVisible;
  /**
   * Hidden chrome takes no clicks: its descendants carry `pointer-events-auto` (bar, header), so
   * they are forced off too. Keyboard focus still reaches them and wakes the chrome.
   */
  const chromeFade = cn(
    'transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none',
    hidden && 'pointer-events-none opacity-0 [&_*]:pointer-events-none',
  );
  const onChromePointerEnter = (event: ReactPointerEvent<HTMLElement>) => {
    pointerOnChromeRef.current = event.currentTarget;
  };
  const onChromePointerLeave = (event: ReactPointerEvent<HTMLElement>) => {
    if (pointerOnChromeRef.current === event.currentTarget) {
      pointerOnChromeRef.current = null;
    }
  };

  /**
   * A top bar shares the top row with the header pieces when it fits between them, centred;
   * otherwise the bar keeps the top centre and the header pieces (title, window tools) move down
   * below it, to the same corners (#2597 review: the bar stays centred, nothing overlaps).
   */
  const usableW = Math.max(0, area.w - reservedRight);
  const topBarFitsBesideHeader =
    barSize.w === 0 ||
    ((usableW - barSize.w) / 2 >= headerSpan.startRight + 8 &&
      (headerSpan.endLeft === null ||
        (usableW + barSize.w) / 2 <= headerSpan.endLeft - 8));
  const headerBelowBar =
    !inFlowChrome &&
    placement === 'top' &&
    hasControls &&
    barSize.h > 0 &&
    !topBarFitsBesideHeader;
  /** The header's top: under a top bar that does not fit beside it. */
  const headerTop = headerBelowBar ? barSize.h + 4 : 0;
  /** Bottom of everything floating at the top (notices go under it). */
  const topChromeBottom = Math.max(
    headerTop + headerHeight,
    placement === 'top' && hasControls && barSize.h > 0 ? barSize.h + 8 : 0,
  );
  /** The chips (raised hands, recording): top centre, under a top toolbar rather than behind it. */
  const recordingTop =
    !inFlowChrome && placement === 'top' && hasControls && barSize.h > 0
      ? barSize.h + 14
      : 6;
  /** Notices start under the banners and never under the chips. */
  const noticesTop = Math.max(
    topChromeBottom + (hasBanners ? bannersHeight : 0),
    topChips && recordingHeight > 0 ? recordingTop + recordingHeight + 4 : 0,
  );

  /** Floating bar position: centred on its edge, beside the reserved panel; side bars under the header. */
  const barStyle: CSSProperties =
    placement === 'bottom'
      ? { left: 0, right: reservedRight, bottom: 0 }
      : placement === 'top'
      ? { left: 0, right: reservedRight, top: 0 }
      : placement === 'left'
      ? { left: 0, top: headerHeight, bottom: 0 }
      : { right: reservedRight, top: headerHeight, bottom: 0 };
  const barHiddenShift =
    placement === 'bottom'
      ? 'translate-y-2'
      : placement === 'top'
      ? '-translate-y-2'
      : placement === 'left'
      ? '-translate-x-2'
      : 'translate-x-2';

  /**
   * The chrome reserves nothing (#2597 review): in every window the tiles use the whole canvas
   * and the header pieces and the bar float on their glass over the picture; tile labels, badges
   * and the pager move out of their way (`chromeObstacles`). Only a side panel keeps its room.
   */
  const reservedInsets =
    reservedRight > 0
      ? { top: 0, right: reservedRight, bottom: 0, left: 0 }
      : undefined;
  /** Bar menus never grow past the call (the dock is short). */
  const menuMaxH = Math.max(
    96,
    vertical
      ? area.h - headerHeight - 16
      : area.h - (barSize.h || buttonPx) - 24,
  );

  const stageNode = stageOverride ?? (
    <HumanChatPanelCallStage
      {...stage}
      layout={isLarge ? 'fullView' : 'panel'}
      panelFlush
      fullViewOpen={isLarge}
      isDocumentPipOpen={mode === 'pip' || inPip}
      chromeObstacles={shownObstacles}
      reservedInsets={reservedInsets}
    />
  );

  return (
    <div
      ref={rootRef}
      data-call-surface={mode}
      data-call-chrome-hidden={hidden ? '' : undefined}
      className={cn(
        'relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[color:var(--hypha-ink,#040404)] text-white',
        hidden && 'cursor-none',
      )}
      onPointerDownCapture={() => {
        lastInputKeyboardRef.current = false;
      }}
      onKeyDownCapture={() => {
        lastInputKeyboardRef.current = true;
      }}
      onPointerMove={autoHideActive ? wake : undefined}
      onPointerDown={autoHideActive ? wake : undefined}
      onFocusCapture={autoHideActive ? wake : undefined}
    >
      {inFlowChrome && header ? (
        <div ref={headerRef} className="relative z-30 shrink-0">
          <CallSurfaceHeaderContext.Provider value={STRIP_HEADER}>
            {header}
          </CallSurfaceHeaderContext.Provider>
        </div>
      ) : null}
      {inFlowChrome && banners ? (
        <div ref={bannersRef} className="relative z-30 shrink-0">
          {banners}
        </div>
      ) : null}
      {inFlowChrome && notices ? (
        <div
          ref={noticesRef}
          className="relative shrink-0"
          style={{ zIndex: NOTICE_LAYER }}
        >
          {notices}
        </div>
      ) : null}
      <div ref={areaRef} className="relative min-h-0 min-w-0 flex-1">
        <div
          className={cn(
            'absolute inset-0 flex min-h-0 min-w-0 flex-col overflow-hidden',
            lockStagePointer
              ? 'pointer-events-none [&_*]:pointer-events-none [&_[data-call-badge-control]]:pointer-events-auto [&_[data-call-interactive]]:pointer-events-auto'
              : '[&_video]:pointer-events-none [&_canvas]:pointer-events-none [&_[data-call-interactive]]:pointer-events-auto',
          )}
        >
          {stageNode}
        </div>
        {topChips ? (
          <div
            ref={recordingRef}
            data-call-surface-recording=""
            className="pointer-events-none absolute inset-x-0 flex justify-center gap-[6px]"
            style={{
              top: recordingTop,
              zIndex: NOTICE_LAYER + 1,
              right: reservedRight,
            }}
          >
            {topChips}
          </div>
        ) : null}
        {reservedRight > 0 ? (
          <div
            data-call-reserved-panel=""
            className="absolute inset-y-0 right-0 z-20"
            style={{ width: reservedRight }}
          >
            {reservedContent}
          </div>
        ) : null}
        {!inFlowChrome && header ? (
          <div
            ref={headerRef}
            data-call-surface-header-below-bar={headerBelowBar ? '' : undefined}
            /**
             * Transparent: only its glass pieces (and the dock's drag zone) take the pointer. No
             * z-index of its own: the pieces go over the notices and chips, the drag zone under.
             */
            className={cn(
              'pointer-events-none absolute left-0',
              chromeFade,
              hidden && '-translate-y-1 motion-reduce:translate-y-0',
            )}
            style={{ top: headerTop, right: reservedRight }}
          >
            <CallSurfaceHeaderContext.Provider
              value={{
                floating: true,
                onPointerEnter: onChromePointerEnter,
                onPointerLeave: onChromePointerLeave,
              }}
            >
              {header}
            </CallSurfaceHeaderContext.Provider>
          </div>
        ) : null}
        {!inFlowChrome && banners ? (
          <div
            ref={bannersRef}
            className={cn('absolute inset-x-0 z-30', chromeFade)}
            style={{ top: topChromeBottom }}
            onPointerEnter={onChromePointerEnter}
            onPointerLeave={onChromePointerLeave}
          >
            {banners}
          </div>
        ) : null}
        {!inFlowChrome && notices ? (
          <div
            ref={noticesRef}
            data-call-surface-notices=""
            className="pointer-events-none absolute inset-x-0"
            style={{
              top: noticesTop,
              right: drawerReserve,
              zIndex: NOTICE_LAYER,
            }}
          >
            {notices}
          </div>
        ) : null}
        {!inFlowChrome && controlsNode ? (
          <div
            ref={barWrapRef}
            data-call-controls-placement={placement}
            className={cn(
              'pointer-events-none absolute z-40 flex',
              vertical ? 'items-center px-[8px]' : 'justify-center px-[8px]',
              placement === 'bottom' &&
                (mode === 'phone'
                  ? 'pb-[max(8px,env(safe-area-inset-bottom))]'
                  : 'pb-[8px]'),
              placement === 'top' && 'pt-[8px]',
              chromeFade,
              hidden &&
                cn(
                  barHiddenShift,
                  'motion-reduce:translate-x-0 motion-reduce:translate-y-0',
                ),
            )}
            style={
              clampMenus
                ? ({
                    ...barStyle,
                    '--hypha-call-menu-max-h': `${menuMaxH}px`,
                    ...(vertical
                      ? {
                          '--hypha-call-dock-popover-max-h': `${Math.max(
                            0,
                            area.h - headerHeight - 16,
                          )}px`,
                        }
                      : {}),
                  } as CSSProperties)
                : barStyle
            }
            onPointerEnter={onChromePointerEnter}
            onPointerLeave={onChromePointerLeave}
          >
            {controlsNode}
          </div>
        ) : null}
        {!inFlowChrome && controlsNode ? (
          <div
            ref={setDrawerHostNode}
            data-call-settings-drawer-host=""
            className={cn(
              'pointer-events-none absolute z-40 flex items-center justify-end',
              chromeFade,
              hidden &&
                'translate-x-2 motion-reduce:translate-x-0 motion-reduce:translate-y-0',
            )}
            style={{
              right: reservedRight,
              top: topChromeBottom,
              bottom:
                placement === 'bottom' && barSize.h > 0 ? barSize.h + 16 : 0,
            }}
            onPointerEnter={onChromePointerEnter}
            onPointerLeave={onChromePointerLeave}
          />
        ) : null}
        {dropEdge && dropEdge !== placement ? (
          <div
            aria-hidden
            data-call-controls-drop-edge={dropEdge}
            className={cn(
              'pointer-events-none absolute z-50 bg-[color:var(--space-accent,var(--color-accent-9))] opacity-80',
              dropEdge === 'bottom' && 'inset-x-0 bottom-0 h-[2px]',
              dropEdge === 'top' && 'inset-x-0 h-[2px]',
              dropEdge === 'left' && 'inset-y-0 left-0 w-[2px]',
              dropEdge === 'right' && 'inset-y-0 w-[2px]',
            )}
            style={
              dropEdge === 'top'
                ? { top: 0 }
                : dropEdge === 'right'
                ? { right: reservedRight }
                : undefined
            }
          />
        ) : null}
      </div>
      {inFlowChrome && controlsNode ? (
        <div
          ref={barWrapRef}
          data-call-controls-placement="inline"
          className="relative z-40 flex shrink-0 justify-center border-t border-white/12 bg-black/45 px-[4px] py-[4px] [&_[data-call-controls-bar]]:border-0 [&_[data-call-controls-glass]]:hidden"
        >
          {controlsNode}
        </div>
      ) : null}
    </div>
  );
}

type CallSurfaceHeaderContextValue = {
  /** Floating glass pieces (every window but the own-share panel, whose header stays a strip). */
  floating: boolean;
  onPointerEnter?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: ReactPointerEvent<HTMLElement>) => void;
};

const STRIP_HEADER: CallSurfaceHeaderContextValue = { floating: false };

const CallSurfaceHeaderContext =
  createContext<CallSurfaceHeaderContextValue>(STRIP_HEADER);

/** The glass of the floating chrome (as the controls bar): translucent, blur, 1 px hairline. */
const CALL_SURFACE_GLASS_CLASS =
  'border border-white/12 bg-black/45 text-white shadow-[0_8px_28px_-12px_rgba(0,0,0,0.6)] backdrop-blur-md backdrop-saturate-150';

/**
 * Header of the surface: the call title and the window actions.
 *
 * Floating (every window but the own-share panel, #2597 review): no full-width strip. The title
 * is a small glass chip at the top start, the window tools one compact glass group at the top
 * end; the picture shows between and around them. In the dock the transparent top zone stays the
 * drag handle (the chip and the empty zone start a drag; buttons do not). In the own-share panel
 * (in flow) it is the strip, as before.
 */
export function CallSurfaceHeader({
  title,
  compact = false,
  draggable = false,
  onDragStart,
  actions,
  safeAreaTop = false,
}: {
  title: ReactNode;
  /** PiP: smaller pieces (a 24 px strip in flow). */
  compact?: boolean;
  /** The dock moves by its header. */
  draggable?: boolean;
  onDragStart?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  actions?: ReactNode;
  /** Phone: clear the status bar. */
  safeAreaTop?: boolean;
}) {
  const { floating, onPointerEnter, onPointerLeave } = useContext(
    CallSurfaceHeaderContext,
  );
  if (floating) {
    return (
      <div
        data-call-surface-header="floating"
        className={cn(
          'pointer-events-none relative flex items-start justify-between touch-manipulation',
          compact ? 'gap-[4px] p-[4px]' : 'gap-[8px] p-[8px]',
          safeAreaTop && 'pt-[max(8px,env(safe-area-inset-top))]',
          draggable && 'cursor-grab active:cursor-grabbing',
        )}
        onPointerDown={onDragStart}
      >
        {draggable ? (
          /**
           * The dock: the whole top zone drags it (transparent, over the picture), under the
           * notices and chips, which stay clickable.
           */
          <div
            data-call-surface-drag-zone=""
            className="pointer-events-auto absolute inset-0"
            style={{ zIndex: NOTICE_LAYER - 1 }}
          />
        ) : null}
        <p
          data-call-surface-glass="title"
          className={cn(
            'pointer-events-auto relative z-30 min-w-0 truncate font-medium text-white/90',
            CALL_SURFACE_GLASS_CLASS,
            compact
              ? 'h-[22px] max-w-[45%] px-[6px] text-[10px] leading-[20px]'
              : 'h-[28px] max-w-[min(18rem,45%)] px-[8px] text-xs leading-[26px]',
          )}
          onPointerEnter={onPointerEnter}
          onPointerLeave={onPointerLeave}
        >
          {title}
        </p>
        {actions ? (
          <div
            data-call-surface-glass="tools"
            className={cn(
              'pointer-events-auto relative z-30 flex shrink-0 items-center empty:hidden',
              CALL_SURFACE_GLASS_CLASS,
              compact ? 'h-[22px] gap-px px-px' : 'h-[28px] gap-[2px] px-[2px]',
            )}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
          >
            {actions}
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div
      data-call-surface-header=""
      className={cn(
        'pointer-events-auto flex items-center gap-1 border-b border-white/12 bg-black/45 text-white backdrop-blur-md backdrop-saturate-150 touch-manipulation',
        compact ? 'h-[24px] px-[4px]' : 'h-[36px] px-[8px]',
        safeAreaTop && 'h-auto min-h-[40px] pt-[env(safe-area-inset-top)]',
        draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
      )}
      onPointerDown={onDragStart}
    >
      <p
        className={cn(
          'min-w-0 flex-1 truncate font-medium text-white/90',
          compact ? 'text-[10px] leading-none' : 'text-xs',
        )}
      >
        {title}
      </p>
      {actions}
    </div>
  );
}

/** A square header action: an icon, optionally a short label. */
export function callSurfaceHeaderButtonClass(compact = false): string {
  /** Borderless: the glass group (or the strip) carries the hairline. */
  return cn(
    'inline-flex shrink-0 items-center justify-center gap-1 border border-transparent text-white/85 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 motion-reduce:transition-none',
    compact
      ? 'h-[18px] min-w-[18px] px-[3px] text-[9px]'
      : 'h-[22px] min-w-[24px] px-[5px] text-[11px]',
  );
}

/**
 * The style property that moves a bar menu along the bar. An end-aligned menu (`right-0`) with a
 * definite width ignores `margin-left` (the used `left` is solved from `right`), so it moves
 * through `right`; other menus keep the margin, which composes with their centring translate.
 */
function menuShiftProperty(
  menu: HTMLElement,
  alongY: boolean,
): 'marginTop' | 'marginLeft' | 'right' {
  if (alongY) return 'marginTop';
  return menu.classList.contains('right-0') ? 'right' : 'marginLeft';
}

/** The shift now applied, in the clamp's direction (`right` moves the menu the other way). */
function readMenuShift(
  menu: HTMLElement,
  prop: 'marginTop' | 'marginLeft' | 'right',
): number {
  if (writtenMenuShift.get(menu) !== prop) return 0;
  const value = Number.parseFloat(menu.style[prop]) || 0;
  return prop === 'right' ? -value : value;
}

type MenuShiftProperty = 'marginTop' | 'marginLeft' | 'right';

/**
 * The property each menu's shift was written to. A menu can change classes while it is open (the
 * bar moved edge), so the property to clear is the one written, not the one its classes name now.
 */
const writtenMenuShift = new WeakMap<HTMLElement, MenuShiftProperty>();

function writeMenuShift(
  menu: HTMLElement,
  prop: MenuShiftProperty,
  shift: number,
): void {
  const previous = writtenMenuShift.get(menu);
  if (previous && previous !== prop) menu.style[previous] = '';
  const value = prop === 'right' ? -shift : shift;
  menu.style[prop] = value ? `${value}px` : '';
  if (value) writtenMenuShift.set(menu, prop);
  else writtenMenuShift.delete(menu);
}

function clearMenuShift(menu: HTMLElement): void {
  const previous = writtenMenuShift.get(menu);
  if (previous) menu.style[previous] = '';
  writtenMenuShift.delete(menu);
}
