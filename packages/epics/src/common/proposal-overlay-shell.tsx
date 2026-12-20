'use client';

import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AsideOverlayLayoutProvider } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useTranslations } from 'next-intl';
import { useSpaceAccentPortalStyles } from '../spaces/components/space-accent-portal-context';
import { spaceThemeStyleValue } from '../spaces/utils/space-theme-style';
import {
  popMainColumnOverlayScrollLock,
  pushMainColumnOverlayScrollLock,
} from './main-column-scroll';

/** Keep the panel at the top while discussion chat settles (focus / scrollIntoView). */
const OPEN_SCROLL_PIN_MS = 350;

type ProposalOverlayShellProps = {
  children: ReactNode;
  /** Merged onto the inner scroll panel (after defaults) — use for narrower modals e.g. member profile. */
  className?: string;
  /**
   * Stack above another open overlay (e.g. a `?dialog=` host opened from the nav bar while an
   * `@aside` overlay is open). Stays below the side panels (`z-[50]`).
   */
  elevated?: boolean;
};

/**
 * Presentation shell for primary @aside flows (proposals, space settings menus,
 * configure space, create signal modal, etc.).
 *
 * Mobile / tablet portrait: docked sheet (respects `--menu-top-height` and
 * `--sidebar-right-width`).
 *
 * `md` and up: centered overlay using **Radix** `DialogPrimitive.Content` from
 * `@radix-ui/react-dialog` (built-in `role="dialog"` + focus scope + screen-reader
 * wiring). We intentionally **do not** wrap `packages/ui`’s `Dialog`/`DialogContent`
 * here: those render a bundled overlay + default close control and fight
 * parallel-route close + `z-index` rules (Dropdown/Popover portaled to `body`,
 * {@link MenuTop} at `z-30`).
 *
 * **Non-modal** `DialogPrimitive.Root` (`modal={false}`): does not trap focus or
 * inert sibling trees, so Human/AI side panels stay interactive (open, close,
 * type) while this overlay is open. Escape and scrim dismissal stay suppressed
 * so close remains on in-app routes.
 *
 * Plain scrim: we still render the scrim `div` ourselves (aligned with MenuTop).
 *
 * **Portals:** `DialogPrimitive.Portal` renders under `document.body`. `--sidebar-*` and
 * `--main-column-scrollbar-width` are mirrored onto `document.documentElement` by
 * {@link PanelWrapLayout} so fixed positioning math matches the main column.
 * A saved theme copies its paint onto the shell. The shell also carries
 * `data-space-theme`, so inputs, selects, and the pin map read the space paper
 * here instead of the Hypha surface computed on the document.
 *
 * **MenuTop:** `layout.tsx` uses `z-30` for the nav strip with AI/Human panel triggers.
 * The dialog **host** starts at **`--menu-top-height`** (not `top:0`) so it does not overlap the
 * menu strip. **`z-[41]`** still stacks above the menu; the host uses **`pointer-events-none`**
 * on **`md+`** so clicks pass through to the menu and panel triggers, while the inner panel uses
 * **`pointer-events-auto`** so the modal stays interactive. Sidebars use `z-[50]` above the scrim.
 *
 * While open, the **main column** scroll is **frozen** (so only the modal’s `narrow-scrollbar` is
 * active — no double vertical rails). Human/AI panel / page body are not locked.
 *
 * Default desktop max size is a **mid** footprint (between a narrow chooser and the old full-width
 * card); pass {@link className} to override per flow (e.g. member profile at 640px).
 */
export function ProposalOverlayShell({
  children,
  className,
  elevated = false,
}: ProposalOverlayShellProps) {
  const tModalAside = useTranslations('ModalAside');
  const spaceAccentPortalStyle = useSpaceAccentPortalStyles();
  const themePaper = spaceThemeStyleValue(
    spaceAccentPortalStyle,
    '--space-theme-paper',
  );
  const fontKind = spaceThemeStyleValue(
    spaceAccentPortalStyle,
    '--space-theme-font',
  );
  const look = spaceThemeStyleValue(
    spaceAccentPortalStyle,
    '--space-theme-look',
  );
  const energyType = fontKind === 'energy';
  const brandType = fontKind === 'brand';
  const buttonRadius = spaceThemeStyleValue(
    spaceAccentPortalStyle,
    '--space-button-radius',
  );
  const buttonShape =
    buttonRadius === '999px'
      ? 'pill'
      : buttonRadius === '8px'
      ? 'soft'
      : 'square';
  const cardSoft =
    spaceThemeStyleValue(spaceAccentPortalStyle, '--space-card-radius') ===
    '16px';
  const gradient = Boolean(
    spaceThemeStyleValue(spaceAccentPortalStyle, '--space-theme-accent-end'),
  );
  const sentence =
    spaceThemeStyleValue(spaceAccentPortalStyle, '--space-theme-label') ===
    'sentence';
  const darkPage =
    spaceThemeStyleValue(spaceAccentPortalStyle, '--space-theme-page') ===
    'dark';
  const selection = Boolean(
    spaceThemeStyleValue(spaceAccentPortalStyle, '--space-theme-selection'),
  );
  const raised = Boolean(
    spaceThemeStyleValue(spaceAccentPortalStyle, '--space-theme-raised') ||
      spaceThemeStyleValue(spaceAccentPortalStyle, '--space-theme-raised-dark'),
  );
  const overlayPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    pushMainColumnOverlayScrollLock();
    return () => {
      popMainColumnOverlayScrollLock();
    };
  }, []);

  /**
   * Open at the proposal title, not Discussion. Radix open-autofocus and nested
   * chat `scrollIntoView` / composer focus otherwise drag this panel down.
   */
  useLayoutEffect(() => {
    const el = overlayPanelRef.current;
    if (!el) return;
    el.scrollTop = 0;
    let cancelled = false;
    const pinUntil = performance.now() + OPEN_SCROLL_PIN_MS;
    const pin = () => {
      if (!cancelled && el.scrollTop !== 0) el.scrollTop = 0;
    };
    const onScroll = () => {
      if (performance.now() > pinUntil) return;
      pin();
    };
    el.addEventListener('scroll', onScroll);
    const userInputEvents = [
      'wheel',
      'touchstart',
      'keydown',
      'pointerdown',
    ] as const;
    const releasePin = () => {
      cancelled = true;
      el.removeEventListener('scroll', onScroll);
      for (const type of userInputEvents) {
        el.removeEventListener(type, releasePin);
      }
    };
    for (const type of userInputEvents) {
      el.addEventListener(type, releasePin, { passive: true });
    }
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      pin();
      raf2 = requestAnimationFrame(pin);
    });
    const release = window.setTimeout(releasePin, OPEN_SCROLL_PIN_MS);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      window.clearTimeout(release);
      releasePin();
    };
  }, []);

  /** Stronger scrollbar thumb while actively scrolling (WebKit + Firefox via class in narrow.css). */
  useEffect(() => {
    const el = overlayPanelRef.current;
    if (!el) return;
    let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null;
    let raf = 0;

    const clearScrollingClass = () => {
      el.classList.remove('narrow-scrollbar-scrolling');
    };

    const onScroll = () => {
      el.classList.add('narrow-scrollbar-scrolling');
      if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
      scrollIdleTimer = setTimeout(() => {
        scrollIdleTimer = null;
        clearScrollingClass();
      }, 650);
    };

    const scheduleScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        onScroll();
      });
    };

    el.addEventListener('scroll', scheduleScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', scheduleScroll);
      if (raf) cancelAnimationFrame(raf);
      if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
      clearScrollingClass();
    };
  }, []);

  return (
    <AsideOverlayLayoutProvider mode="modal-shell">
      <DialogPrimitive.Root modal={false} open>
        <DialogPrimitive.Portal>
          {/* Plain scrim below MenuTop (z-30); starts under --menu-top-height */}
          <div
            className={cn(
              'fixed bottom-0 hidden bg-black/45 md:block',
              elevated ? 'z-[42]' : 'z-40',
              'left-[var(--sidebar-left-width,0px)] right-[calc(var(--sidebar-right-width,0px)+var(--main-column-scrollbar-width,10px))]',
              'top-[var(--menu-top-height,70px)]',
            )}
            aria-hidden
          />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              const panel = overlayPanelRef.current;
              if (!panel) return;
              panel.scrollTop = 0;
              panel.focus({ preventScroll: true });
            }}
            onInteractOutside={(event) => {
              // Composer attach / emoji / selects portal to body. Blocking those
              // pointer events makes discussion tools feel read-only.
              const target = event.target;
              if (
                target instanceof Element &&
                target.closest(
                  '[data-radix-popper-content-wrapper], [role="listbox"], [data-testid="hypha-emoji-picker-panel"]',
                )
              ) {
                return;
              }
              event.preventDefault();
            }}
            onEscapeKeyDown={(e) => e.preventDefault()}
            className={cn(
              elevated ? 'z-[43]' : 'z-[41]',
              'fixed outline-none max-md:inset-auto max-md:bottom-0 max-md:left-0 max-md:top-[var(--menu-top-height,70px)] max-md:right-0 max-md:h-auto max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:bg-page-background max-md:shadow-none max-md:dark:bg-background-2',
              /* Host is click-through on desktop so MenuTop (z-30) stays usable; modal surface re-enables hits */
              'pointer-events-auto md:pointer-events-none',
              'md:left-[var(--sidebar-left-width,0px)] md:right-[calc(var(--sidebar-right-width,0px)+var(--main-column-scrollbar-width,10px))] md:bottom-0 md:top-[var(--menu-top-height,70px)] md:flex md:items-center md:justify-center md:overflow-hidden md:bg-transparent md:p-5',
            )}
          >
            <DialogPrimitive.Title className="sr-only">
              {tModalAside('panelAccessibleName')}
            </DialogPrimitive.Title>
            {/*
              Outer shell: overflow-hidden keeps the scroll region clipped.
              Square, flat — no rounded-xl / shadow lift on the modal surface.
              Theme tokens are computed on the document, so this shell is marked
              when a space paint is copied here. Settings fields and the pin map
              then use that paper instead of the Hypha surface.
            */}
            <div
              className={cn(
                'pointer-events-auto relative flex w-full min-h-0 flex-col outline-none md:mx-auto',
                'md:z-10 md:flex-initial md:max-h-[min(720px,calc(100dvh_-_var(--menu-top-height,70px)_-_2.5rem))] md:max-w-[min(896px,calc(100vw_-_var(--sidebar-left-width,0px)_-_var(--sidebar-right-width,0px)_-_var(--main-column-scrollbar-width,10px)_-_2.5rem))]',
                'max-md:max-h-[calc(100dvh_-_var(--menu-top-height,70px))]',
                'overflow-hidden rounded-none font-sans md:border md:border-border md:bg-page-background md:shadow-none md:dark:bg-background-2',
                'max-md:rounded-none max-md:border-0 max-md:bg-page-background max-md:shadow-none max-md:dark:bg-background-2',
                className,
              )}
              style={spaceAccentPortalStyle}
              data-space-accent-scope
              data-space-theme={themePaper ? 'fixed' : undefined}
              data-space-look={
                themePaper && (look === 'brand' || look === 'energy')
                  ? look
                  : undefined
              }
              data-space-font={
                energyType ? 'energy' : brandType ? 'brand' : undefined
              }
              data-space-button={themePaper ? buttonShape : undefined}
              data-space-card={themePaper && cardSoft ? 'soft' : undefined}
              data-space-label={themePaper && sentence ? 'sentence' : undefined}
              data-space-fill={themePaper && gradient ? 'gradient' : undefined}
              data-space-page={themePaper && darkPage ? 'dark' : undefined}
              data-space-selection={themePaper && selection ? '' : undefined}
              data-space-raised={themePaper && raised ? '' : undefined}
            >
              <div
                ref={overlayPanelRef}
                className="min-h-0 w-full flex-1 overflow-y-auto narrow-scrollbar"
                id="proposal-overlay-panel"
                role="document"
                tabIndex={-1}
                style={{ overflowAnchor: 'none' }}
              >
                <div className="p-4 lg:p-7">{children}</div>
              </div>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </AsideOverlayLayoutProvider>
  );
}
