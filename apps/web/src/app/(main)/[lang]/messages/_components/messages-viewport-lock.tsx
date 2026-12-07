'use client';

import { useEffect, useRef, type ReactNode } from 'react';

import {
  messagesChannelMenuOverflows,
  messagesListFrameHeight,
  messagesVisibleViewportHeight,
} from './messages-frame-height';

export {
  messagesChannelMenuOverflows,
  messagesListFrameHeight,
  messagesVisibleViewportHeight,
} from './messages-frame-height';

const DESKTOP_MENU = '(min-width: 80rem)';
/** Side-by-side channel menu + conversation list (Tailwind `lg`). */
const DESKTOP_INBOX = '(min-width: 64rem)';

function mobileTabOffset(): number {
  if (window.matchMedia(DESKTOP_MENU).matches) return 0;
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--mobile-tab-offset')
    .trim();
  if (!raw) return 96;
  const probe = document.createElement('div');
  probe.style.position = 'absolute';
  probe.style.height = raw;
  probe.style.visibility = 'hidden';
  document.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height || 96;
}

function menuOffset(): number {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--menu-top-height')
    .trim();
  if (!raw) return 72;
  const probe = document.createElement('div');
  probe.style.position = 'absolute';
  probe.style.height = raw;
  probe.style.visibility = 'hidden';
  document.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height || 72;
}

function clearListFrameHeight(root: HTMLElement) {
  const list = root.querySelector('[data-messages-list-frame]');
  if (list instanceof HTMLElement) {
    list.style.height = '';
    list.style.maxHeight = '';
  }
  const filters = root.querySelector('[data-messages-filters]');
  if (filters instanceof HTMLElement) {
    filters.style.maxHeight = '';
    filters.style.minHeight = '';
    filters.style.overflowY = '';
    filters.style.overscrollBehavior = '';
  }
}

function assignPx(
  style: CSSStyleDeclaration,
  prop: 'height' | 'maxHeight',
  px: number,
) {
  const next = `${px}px`;
  if (style[prop] !== next) style[prop] = next;
}

/**
 * Page still scrolls. The conversation list and the channel menu share one
 * cap, so an expanded Spaces menu scrolls and ends level with the list.
 * A shorter menu still chains the wheel to the page. Footer stays below the fold.
 */
export function MessagesViewportLock({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rootNode = ref.current;
    if (!rootNode) return;
    // Nested fit()/observers must see a definite element — TS does not keep
    // the null narrow on a const captured from ref.current.
    const root: HTMLElement = rootNode;

    let frame = 0;
    let menuWatch: HTMLElement | null = null;
    let filtersWatch: HTMLElement | null = null;
    let filtersMutations: MutationObserver | null = null;

    const scheduleFit = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        fit();
      });
    };

    const resizeObserver = new ResizeObserver(scheduleFit);

    const watchMenu = (filters: HTMLElement) => {
      const menu =
        filters.querySelector('nav > div') ??
        filters.querySelector('nav') ??
        filters.firstElementChild;
      if (!(menu instanceof HTMLElement) || menu === menuWatch) return;
      if (menuWatch) resizeObserver.unobserve(menuWatch);
      menuWatch = menu;
      resizeObserver.observe(menu);
    };

    const watchFilters = () => {
      const filters = root.querySelector('[data-messages-filters]');
      if (!(filters instanceof HTMLElement)) return;
      if (filters !== filtersWatch) {
        filtersWatch = filters;
        filtersMutations?.disconnect();
        filtersMutations = new MutationObserver(() => {
          watchMenu(filters);
          scheduleFit();
        });
        filtersMutations.observe(filters, {
          childList: true,
          subtree: true,
        });
      }
      watchMenu(filters);
    };

    function fit() {
      const list = root.querySelector('[data-messages-list-frame]');
      const desktopInbox = window.matchMedia(DESKTOP_INBOX).matches;
      const viewportBottom = messagesVisibleViewportHeight({
        innerHeight: window.innerHeight,
        visualHeight: window.visualViewport?.height,
        hidden: document.hidden,
      });
      // Keep the last good cap while the tab is hidden or the window
      // reports a collapsed height. Clearing it here is what left the
      // menu behind after inactivity.
      if (viewportBottom == null) return;

      if (desktopInbox && list instanceof HTMLElement) {
        const offset = menuOffset();
        const tabOffset = mobileTabOffset();
        const height = messagesListFrameHeight({
          viewportBottom,
          menuOffset: offset,
          tabOffset,
        });
        assignPx(list.style, 'height', height);
        assignPx(list.style, 'maxHeight', height);
        watchFilters();
        const filters = filtersWatch;
        if (filters instanceof HTMLElement) {
          // Same outer height as the list, so the columns end on one line.
          // Always keep a scrollport once capped: overflow:visible still paints
          // past max-height, which is how Network ended up clipped with no
          // scrollbar. Chain-scroll still forwards the wheel when the menu
          // fits. overscroll contain only when the menu itself scrolls — on a
          // short menu it would trap the page wheel in Chromium/Firefox.
          const frameHeight = Math.round(list.getBoundingClientRect().height);
          const menuHeight = frameHeight > 0 ? frameHeight : height;
          const box = filters.querySelector('nav > div');
          const contentHeight =
            box instanceof HTMLElement
              ? box.offsetHeight
              : filters.scrollHeight;
          const overflows = messagesChannelMenuOverflows(
            contentHeight,
            menuHeight,
          );
          const currentCap = Number.parseFloat(filters.style.maxHeight);
          if (
            !Number.isFinite(currentCap) ||
            Math.abs(currentCap - menuHeight) > 1
          ) {
            filters.style.maxHeight = `${menuHeight}px`;
          }
          if (filters.style.minHeight !== '0') filters.style.minHeight = '0';
          if (filters.style.overflowY !== 'auto') {
            filters.style.overflowY = 'auto';
          }
          const overscroll = overflows ? 'contain' : '';
          if (filters.style.overscrollBehavior !== overscroll) {
            filters.style.overscrollBehavior = overscroll;
          }
        }
        return;
      }

      clearListFrameHeight(root);
    }

    const onVisible = () => {
      if (!document.hidden) fit();
    };
    const mountObserver = new MutationObserver(() => {
      const before = filtersWatch;
      watchFilters();
      const listReady = Boolean(
        root.querySelector('[data-messages-list-frame]'),
      );
      // Messages has both shells; archived has only the list. Keep watching
      // until the menu exists on Messages so a late filter mount still caps.
      if (filtersWatch || (listReady && !root.querySelector('nav'))) {
        mountObserver.disconnect();
        if (!before && filtersWatch) scheduleFit();
      } else if (listReady && !before) {
        scheduleFit();
      }
    });

    fit();
    watchFilters();
    if (!filtersWatch) {
      mountObserver.observe(root, { childList: true, subtree: true });
    }
    resizeObserver.observe(document.documentElement);
    window.addEventListener('resize', fit);
    window.addEventListener('focus', fit);
    window.addEventListener('pageshow', fit);
    document.addEventListener('visibilitychange', onVisible);
    window.visualViewport?.addEventListener('resize', fit);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mountObserver.disconnect();
      filtersMutations?.disconnect();
      window.removeEventListener('resize', fit);
      window.removeEventListener('focus', fit);
      window.removeEventListener('pageshow', fit);
      document.removeEventListener('visibilitychange', onVisible);
      window.visualViewport?.removeEventListener('resize', fit);
      if (root) clearListFrameHeight(root);
    };
  }, []);

  return (
    <div ref={ref} className="w-full min-w-0">
      {children}
    </div>
  );
}
