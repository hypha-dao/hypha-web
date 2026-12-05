'use client';

import { useCallback, useEffect, useRef, type RefCallback } from 'react';

import { scrollMainColumnBy } from './main-column-scroll';

/**
 * Leftover wheel/touch delta once an inner list is at its top or bottom.
 * Null while the list can still move — the page must stay put.
 * A list that cannot scroll forwards the whole delta.
 */
export function boundaryScrollLeftover(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  deltaY: number,
): number | null {
  if (!Number.isFinite(deltaY) || deltaY === 0) return null;
  const max = Math.max(0, scrollHeight - clientHeight);
  if (max <= 1) return deltaY;
  const next = scrollTop + deltaY;
  if (deltaY < 0 && next < 0) return next;
  if (deltaY > 0 && next > max) return next - max;
  return null;
}

function isInnerScrollport(el: HTMLElement): boolean {
  const overflowY = getComputedStyle(el).overflowY;
  return overflowY === 'auto' || overflowY === 'scroll';
}

/**
 * While a sticky column is still below its stick line, the page owns the
 * gesture. Crossing the line in one event keeps the remainder inside the
 * column, so the banner and the fold do not trade scroll ports mid-wheel.
 * Null once the column is already stuck — the inner scroller takes over.
 */
export function splitScrollBeforeStick(
  elementTop: number,
  stickyTop: number,
  scrollTop: number,
  deltaY: number,
): { page: number; inner: number } | null {
  if (!Number.isFinite(deltaY) || deltaY === 0) return null;
  if (!Number.isFinite(elementTop) || !Number.isFinite(stickyTop)) return null;
  const slack = elementTop - stickyTop;
  if (slack <= 2) return null;
  if (deltaY < 0) {
    if (scrollTop > 0) {
      const inner = Math.max(deltaY, -scrollTop);
      return { page: deltaY - inner, inner };
    }
    return { page: deltaY, inner: 0 };
  }
  if (deltaY <= slack) return { page: deltaY, inner: 0 };
  return { page: slack, inner: deltaY - slack };
}

function applyStickyHandoff(
  el: HTMLElement,
  deltaY: number,
  handoffAtSticky: () => boolean,
): boolean {
  if (!handoffAtSticky()) return false;
  const stickyTop = Number.parseFloat(getComputedStyle(el).top);
  const split = splitScrollBeforeStick(
    el.getBoundingClientRect().top,
    stickyTop,
    el.scrollTop,
    deltaY,
  );
  if (!split) return false;
  if (split.page !== 0) scrollMainColumnBy(split.page);
  if (split.inner !== 0) el.scrollTop += split.inner;
  return true;
}

/**
 * At the edge of this scroller, move the main column. No-op in the middle.
 * Upward leftover opens the space banner (page scroll); downward reaches the
 * footer. When the banner is off there is simply less page above the fold.
 * `handoffAtSticky` keeps that same path while the column is still traveling
 * with the page, so locking does not swap overflow mid-gesture.
 */
export function attachChainScrollAtEdge(
  el: HTMLElement,
  handoffAtSticky: () => boolean = () => false,
): () => void {
  const onWheel = (event: WheelEvent) => {
    if (!isInnerScrollport(el)) return;
    if (applyStickyHandoff(el, event.deltaY, handoffAtSticky)) {
      event.preventDefault();
      return;
    }
    const leftover = boundaryScrollLeftover(
      el.scrollTop,
      el.clientHeight,
      el.scrollHeight,
      event.deltaY,
    );
    if (leftover == null) return;
    // Own the edge handoff — otherwise the browser rubber-bands here while we
    // also nudge the page, which reads as a hitch at the top/bottom.
    event.preventDefault();
    scrollMainColumnBy(leftover);
  };

  let lastY = 0;
  const onTouchStart = (event: TouchEvent) => {
    lastY = event.touches[0]?.clientY ?? 0;
  };
  const onTouchMove = (event: TouchEvent) => {
    const y = event.touches[0]?.clientY;
    if (y == null) return;
    const delta = lastY - y;
    lastY = y;
    if (!isInnerScrollport(el)) return;
    if (applyStickyHandoff(el, delta, handoffAtSticky)) {
      event.preventDefault();
      return;
    }
    const leftover = boundaryScrollLeftover(
      el.scrollTop,
      el.clientHeight,
      el.scrollHeight,
      delta,
    );
    if (leftover == null) return;
    event.preventDefault();
    scrollMainColumnBy(leftover);
  };

  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('touchstart', onTouchStart, { passive: true });
  el.addEventListener('touchmove', onTouchMove, { passive: false });
  return () => {
    el.removeEventListener('wheel', onWheel);
    el.removeEventListener('touchstart', onTouchStart);
    el.removeEventListener('touchmove', onTouchMove);
  };
}

/**
 * Callback ref: chain only while this node is an overflow scrollport.
 * `handoffAtSticky` is for fold columns that also travel with the page
 * until they lock (space overview, with or without the cover).
 */
export function useChainScrollAtEdge(options?: {
  handoffAtSticky?: boolean;
}): RefCallback<HTMLElement> {
  const handoffRef = useRef(false);
  handoffRef.current = options?.handoffAtSticky ?? false;
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      cleanup.current?.();
      cleanup.current = null;
    },
    [],
  );
  return useCallback((node: HTMLElement | null) => {
    cleanup.current?.();
    cleanup.current = node
      ? attachChainScrollAtEdge(node, () => handoffRef.current)
      : null;
  }, []);
}
