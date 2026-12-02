/**
 * Test helpers for the mycelium layer (#2597 Step E): animation frames and tab visibility under
 * the control of the test (no real clock, no real frames).
 */

export type ManualFrames = {
  /** Frames requested and not yet run or cancelled. */
  pending(): number;
  /** Total `requestAnimationFrame` calls so far. */
  requested(): number;
  /** Run the pending frames with this timestamp. */
  step(nowMs: number): void;
  restore(): void;
};

export function installManualFrames(): ManualFrames {
  const view = document.defaultView!;
  const original = {
    request: view.requestAnimationFrame,
    cancel: view.cancelAnimationFrame,
  };
  const queue = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  let requested = 0;
  view.requestAnimationFrame = (callback: FrameRequestCallback) => {
    const id = nextId;
    nextId += 1;
    requested += 1;
    queue.set(id, callback);
    return id;
  };
  view.cancelAnimationFrame = (id: number) => {
    queue.delete(id);
  };
  return {
    pending: () => queue.size,
    requested: () => requested,
    step(nowMs) {
      /**
       * As the browser does: snapshot the handles, then take each callback just before it runs, so
       * one cancelled by an earlier callback of this frame is skipped and one requested during
       * the frame waits for the next step.
       */
      const handles = [...queue.keys()];
      for (const handle of handles) {
        const callback = queue.get(handle);
        if (!callback) continue;
        queue.delete(handle);
        callback(nowMs);
      }
    },
    restore() {
      queue.clear();
      view.requestAnimationFrame = original.request;
      view.cancelAnimationFrame = original.cancel;
    },
  };
}

export type ManualVisibility = {
  set(state: 'visible' | 'hidden'): void;
  restore(): void;
};

export function installManualVisibility(): ManualVisibility {
  let state: 'visible' | 'hidden' = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  return {
    set(next) {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    },
    restore() {
      /** Back to the prototype's getter. */
      delete (document as unknown as Record<string, unknown>).visibilityState;
    },
  };
}
