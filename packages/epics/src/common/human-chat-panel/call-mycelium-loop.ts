'use client';

import { useEffect, type RefObject } from 'react';

/**
 * The ONE animation loop of the mycelium layer (#2597 Step E).
 *
 * `frame(nowMs)` is called once per animation frame while `active` is true and the document that
 * holds `anchor` is visible. It stops (no frame is even requested) when the tab is hidden, when
 * `active` turns false and on unmount, and starts again on its own. The loop never touches React
 * state: whatever `frame` does goes straight to the DOM. Pass a `frame` with a stable identity
 * (a new function restarts the loop).
 *
 * The window is the one of the anchor's document, read when the loop starts.
 */
export function useCallMyceliumLoop(
  anchor: RefObject<Element | null>,
  frame: (nowMs: number) => void,
  active: boolean,
): void {
  useEffect(() => {
    if (!active) return;
    const doc = anchor.current?.ownerDocument;
    const view = doc?.defaultView;
    if (!doc || !view || typeof view.requestAnimationFrame !== 'function') {
      return;
    }
    let handle: number | null = null;

    const tick = (nowMs: number) => {
      handle = null;
      frame(nowMs);
      schedule();
    };
    function schedule() {
      if (handle !== null || doc!.visibilityState === 'hidden') return;
      handle = view!.requestAnimationFrame(tick);
    }
    function stop() {
      if (handle === null) return;
      view!.cancelAnimationFrame(handle);
      handle = null;
    }
    const onVisibility = () => {
      if (doc.visibilityState === 'hidden') stop();
      else schedule();
    };

    doc.addEventListener('visibilitychange', onVisibility);
    schedule();
    return () => {
      doc.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [active, anchor, frame]);
}
