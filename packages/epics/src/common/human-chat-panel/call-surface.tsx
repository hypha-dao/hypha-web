'use client';

import {
  useCallback,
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
  /** The dock: clicks on tiles do nothing, except the tile controls. */
  lockStagePointer?: boolean;
  header?: ReactNode;
  /** Alerts and notices, under the header. */
  banners?: ReactNode;
  controls: CallSurfaceControlsProps | null;
  /** The layout picker (large views), shown in the bar's share group. */
  layoutControl?: (input: {
    triggerClassName: string;
    side: CallControlsPlacement;
  }) => ReactNode;
  /** The member's stored edge; the mode may not allow it (then the bottom edge). */
  placement: CallControlsPlacement;
  onPlacementChange?: (placement: CallControlsPlacement) => void;
  /** Something needs an answer: the chrome does not hide. */
  holdChromeVisible?: boolean;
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

  useEffect(() => {
    if (!open || !focusMenuOnOpenRef.current) return;
    focusMenuOnOpenRef.current = false;
    const items = menuItems();
    const checked = items.find(
      (item) => item.getAttribute('aria-checked') === 'true',
    );
    (checked ?? items[0])?.focus();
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
    doc.addEventListener('pointerdown', onDown);
    doc.addEventListener('keydown', onKey);
    return () => {
      doc.removeEventListener('pointerdown', onDown);
      doc.removeEventListener('keydown', onKey);
    };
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
            'z-[70] min-w-40 border border-zinc-700 bg-zinc-900 px-1 py-1 text-white shadow-xl',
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
              className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-sm transition-colors hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
            >
              {t(EDGE_LABEL[edge])}
              {edge === placement ? (
                <span
                  aria-hidden
                  className="h-1.5 w-1.5 bg-[color:var(--space-accent,var(--color-accent-9))]"
                />
              ) : null}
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
 * - In the large views on a fine pointer the chrome fades after 3 s without pointer or keys,
 *   never while a menu is open, focus or the pointer is inside it, or something needs an answer.
 * - Tile labels under the chrome move out of its way (the stage gets the chrome's rects).
 * - The own-share panel (`sharePanel`) keeps its header and bar in flow, measured.
 */
export function CallSurface({
  mode,
  inPip = false,
  coarsePointer,
  stage,
  stageOverride,
  lockStagePointer = false,
  header,
  banners,
  controls,
  layoutControl,
  placement: storedPlacement,
  onPlacementChange,
  holdChromeVisible = false,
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
  const barWrapRef = useRef<HTMLDivElement | null>(null);

  const [area, setArea] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [headerHeight, setHeaderHeight] = useState(0);
  const [obstacles, setObstacles] = useState<CallRect[]>([]);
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
      const root = rootRef.current;
      if (root && onChromeHeightChange) {
        const chrome = Math.round(
          root.getBoundingClientRect().height - base.height,
        );
        onChromeHeightChange(Math.max(0, chrome));
      }
      return;
    }
    const bar = barWrapRef.current?.querySelector('[data-call-controls-bar]');
    /**
     * A faded bar is still in the DOM (its size and band are kept, nothing jumps); a bar that is
     * gone (no controls) frees its band.
     */
    const w = bar ? Math.round((bar as HTMLElement).offsetWidth) : 0;
    const h = bar ? Math.round((bar as HTMLElement).offsetHeight) : 0;
    setBarSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    const next = [
      headerRect,
      rectIn(bannersRef.current, base),
      rectIn(bar ?? null, base),
    ].filter((rect): rect is CallRect => rect !== null);
    setObstacles((prev) => (sameRects(prev, next) ? prev : next));
  }, [inFlowChrome, onChromeHeightChange]);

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
      barWrapRef.current,
      barWrapRef.current?.querySelector('[data-call-controls-bar]') ?? null,
    ]) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
    // The chrome nodes come and go with these; their content is watched by the observer.
    // `inPip`: the host changed window, the old window's observer is dead.
  }, [measure, placement, mode, inPip, hasHeader, hasBanners, hasControls]);

  /**
   * A bar menu that would be cut by the call is moved back inside it, along the bar: down/up
   * beside a side bar, sideways above or below a horizontal one (a narrow phone surface). A menu
   * that fits keeps its alignment. The PiP fixes its menus to the window instead.
   */
  const clampMenus = !pipMenus;
  useLayoutEffect(() => {
    const wrap = barWrapRef.current;
    const view = wrap?.ownerDocument.defaultView as
      | (Window & typeof globalThis)
      | null
      | undefined;
    if (!clampMenus || !wrap || !view?.MutationObserver) return;
    const margin = vertical ? 'marginTop' : 'marginLeft';
    const clamp = () => {
      const bounds = areaRef.current?.getBoundingClientRect();
      if (!bounds) return;
      for (const menu of wrap.querySelectorAll<HTMLElement>('[role="menu"]')) {
        const rect = menu.getBoundingClientRect();
        const current = Number.parseFloat(menu.style[margin]) || 0;
        const shift = vertical
          ? callToolbarPopoverShift(
              { top: rect.top - current, bottom: rect.bottom - current },
              { top: bounds.top + headerHeight, bottom: bounds.bottom },
            )
          : callToolbarPopoverShift(
              { top: rect.left - current, bottom: rect.right - current },
              { top: bounds.left, bottom: bounds.right - reservedRight },
            );
        if (shift !== current) menu.style[margin] = shift ? `${shift}px` : '';
      }
    };
    clamp();
    const observer = new view.MutationObserver(clamp);
    observer.observe(wrap, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const menu of wrap.querySelectorAll<HTMLElement>('[role="menu"]')) {
        menu.style[margin] = '';
      }
    };
  }, [clampMenus, vertical, hasControls, headerHeight, area, reservedRight]);

  /** Hidden chrome covers nothing: the labels go back down. */
  const shownObstacles = chromeVisible ? obstacles : [];

  /** Auto-hide, large views only (see `canAutoHideCallChrome`). */
  const autoHideActive = isLarge && !coarsePointer;
  const chromeContains = useCallback((node: Node | null) => {
    if (!node) return false;
    return Boolean(
      headerRef.current?.contains(node) ||
        bannersRef.current?.contains(node) ||
        barWrapRef.current?.contains(node),
    );
  }, []);
  const scheduleHide = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    if (!autoHideActive) return;
    hideTimerRef.current = window.setTimeout(function check() {
      const doc = rootRef.current?.ownerDocument;
      const menuOpen = Boolean(
        barWrapRef.current?.querySelector('[aria-expanded="true"]') ||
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
    layoutSlot: layoutControl?.({
      triggerClassName: callFloatingButtonClass(buttonPx),
      side: popoverSide,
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

  /** Floating bar position: centred on its edge, under the header, beside the reserved panel. */
  const barStyle: CSSProperties =
    placement === 'bottom'
      ? { left: 0, right: reservedRight, bottom: 0 }
      : placement === 'top'
      ? { left: 0, right: reservedRight, top: headerHeight }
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
   * Every window but the phone keeps the bar's band free (tiles never sit under it, the strip
   * layouts included; the band stays while the bar fades, so nothing jumps). In the dock and the
   * PiP, floating over the tiles cut faces and hid whole rows, and the reserved height lets the
   * solver pick a wider grid instead. Phone: the bar floats over the tiles and labels move up.
   */
  /** The own-share panel's chrome is in flow already: nothing to reserve there. */
  const reserveChrome = mode !== 'phone' && !inFlowChrome;
  const barBand = reserveChrome
    ? (vertical ? barSize.w : barSize.h) + (barSize.w > 0 ? 8 : 0)
    : 0;
  /** The header's band is kept free too (no tile is cut under it). */
  const headerBand = reserveChrome ? headerHeight : 0;
  const reservedInsets =
    reservedRight > 0 || barBand > 0 || headerBand > 0
      ? {
          top: headerBand + (placement === 'top' ? barBand : 0),
          right: reservedRight + (placement === 'right' ? barBand : 0),
          bottom: placement === 'bottom' ? barBand : 0,
          left: placement === 'left' ? barBand : 0,
        }
      : undefined;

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
          {header}
        </div>
      ) : null}
      {inFlowChrome && banners ? (
        <div ref={bannersRef} className="relative z-30 shrink-0">
          {banners}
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
            className={cn(
              'absolute inset-x-0 top-0 z-30',
              chromeFade,
              hidden && '-translate-y-1 motion-reduce:translate-y-0',
            )}
            onPointerEnter={onChromePointerEnter}
            onPointerLeave={onChromePointerLeave}
          >
            {header}
          </div>
        ) : null}
        {!inFlowChrome && banners ? (
          <div
            ref={bannersRef}
            className={cn('absolute inset-x-0 z-30', chromeFade)}
            style={{ top: headerHeight }}
            onPointerEnter={onChromePointerEnter}
            onPointerLeave={onChromePointerLeave}
          >
            {banners}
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
              clampMenus && vertical
                ? ({
                    ...barStyle,
                    '--hypha-call-dock-popover-max-h': `${Math.max(
                      0,
                      area.h - headerHeight - 16,
                    )}px`,
                  } as CSSProperties)
                : barStyle
            }
            onPointerEnter={onChromePointerEnter}
            onPointerLeave={onChromePointerLeave}
          >
            {controlsNode}
          </div>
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
                ? { top: headerHeight }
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

/** Header strip of the surface: the call title, then the window actions. */
export function CallSurfaceHeader({
  title,
  compact = false,
  draggable = false,
  onDragStart,
  actions,
  safeAreaTop = false,
}: {
  title: ReactNode;
  /** PiP: a 24 px strip. */
  compact?: boolean;
  /** The dock moves by its header. */
  draggable?: boolean;
  onDragStart?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  actions?: ReactNode;
  /** Phone: clear the status bar. */
  safeAreaTop?: boolean;
}) {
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
  return cn(
    'inline-flex shrink-0 items-center justify-center gap-1 border border-white/12 text-white/85 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 motion-reduce:transition-none',
    compact
      ? 'h-[18px] min-w-[18px] px-[3px] text-[9px]'
      : 'h-[26px] min-w-[26px] px-[6px] text-[11px]',
  );
}
