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

/**
 * How far the space banner still sits below the sticky chrome settle line.
 * Positive = cover still open (need to scroll down to settle).
 * Zero / negative = settled or past settle toward the footer.
 */
export function spaceBannerSettleExcessPx(input: {
  sentinelBottom: number;
  appearAt: number;
}): number {
  if (
    !Number.isFinite(input.sentinelBottom) ||
    !Number.isFinite(input.appearAt)
  ) {
    return 0;
  }
  return input.sentinelBottom - input.appearAt;
}

/**
 * Upward chain-scroll must not reopen the space cover or slide column
 * content under the sticky banner. Downward (footer) is unchanged.
 * `excess` is {@link spaceBannerSettleExcessPx}.
 */
export function clampChainDeltaToBannerFloor(
  deltaY: number,
  excess: number,
): number {
  if (!Number.isFinite(deltaY) || deltaY >= 0) return deltaY;
  if (!Number.isFinite(excess) || excess >= -1) return 0;
  return Math.max(deltaY, excess);
}

function readMenuTopPx(): number {
  if (typeof document === 'undefined') return 70;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(
    '--menu-top-height',
  );
  const n = parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : 70;
}

/** Live banner excess from DOM markers; null when this screen has no banner. */
function readSpaceBannerSettleExcess(): number | null {
  if (typeof document === 'undefined') return null;
  const sentinel = document.querySelector<HTMLElement>(
    '[data-space-banner-bottom]',
  );
  if (!sentinel) return null;
  const bar = document.querySelector<HTMLElement>('[data-space-sticky-bar]');
  const menuTop = readMenuTopPx();
  const barHeight = bar?.getBoundingClientRect().height ?? 0;
  const appearAt =
    menuTop + (Number.isFinite(barHeight) && barHeight > 0 ? barHeight : 0);
  return spaceBannerSettleExcessPx({
    sentinelBottom: sentinel.getBoundingClientRect().bottom,
    appearAt,
  });
}

function isInnerScrollport(el: HTMLElement): boolean {
  const overflowY = getComputedStyle(el).overflowY;
  return overflowY === 'auto' || overflowY === 'scroll';
}

/** At the edge of this scroller, move the main column. No-op in the middle. */
export function attachChainScrollAtEdge(el: HTMLElement): () => void {
  const forward = (deltaY: number) => {
    if (!isInnerScrollport(el)) return;
    const leftover = boundaryScrollLeftover(
      el.scrollTop,
      el.clientHeight,
      el.scrollHeight,
      deltaY,
    );
    if (leftover == null) return;
    const excess = readSpaceBannerSettleExcess();
    const clamped =
      excess == null
        ? leftover
        : clampChainDeltaToBannerFloor(leftover, excess);
    if (clamped === 0) return;
    scrollMainColumnBy(clamped);
  };

  const onWheel = (event: WheelEvent) => {
    forward(event.deltaY);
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
    forward(delta);
  };

  el.addEventListener('wheel', onWheel, { passive: true });
  el.addEventListener('touchstart', onTouchStart, { passive: true });
  el.addEventListener('touchmove', onTouchMove, { passive: true });
  return () => {
    el.removeEventListener('wheel', onWheel);
    el.removeEventListener('touchstart', onTouchStart);
    el.removeEventListener('touchmove', onTouchMove);
  };
}

/** Callback ref: chain only while this node is an overflow scrollport. */
export function useChainScrollAtEdge(): RefCallback<HTMLElement> {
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
    cleanup.current = node ? attachChainScrollAtEdge(node) : null;
  }, []);
}
