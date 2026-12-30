'use client';

import { type RefObject, useLayoutEffect, useState } from 'react';

/** From `lg` up Home is a desktop page, as the Space Overview rail is. */
export const HOME_DESKTOP_QUERY = '(min-width: 1024px)';

/**
 * The narrowest content column that still holds a main column and a rail.
 * With the chat drawer open beside Home the column can fall under this on a
 * desktop, and the widgets then stack.
 */
export const HOME_TWO_COLUMN_MIN_WIDTH = 820;

/** True when the measured column is wide enough, or was never measured. */
export function homeFitsTwoColumns(width: number | null): boolean {
  return width == null || width <= 0 || width >= HOME_TWO_COLUMN_MIN_WIDTH;
}

/**
 * Whether Home is on a phone-sized viewport, and whether its column is wide
 * enough for the rail. Starts as a phone, so the server and the first client
 * render agree and a phone never lays out the two columns first.
 */
export function useHomeColumns(ref: RefObject<HTMLElement | null>): {
  mobile: boolean;
  wide: boolean;
} {
  const [mobile, setMobile] = useState(true);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      setMobile(false);
      return;
    }
    const query = window.matchMedia(HOME_DESKTOP_QUERY);
    const apply = () => setMobile(!query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return { mobile, wide: !mobile && homeFitsTwoColumns(width) };
}
