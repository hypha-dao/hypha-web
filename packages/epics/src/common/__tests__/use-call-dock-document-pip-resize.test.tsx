// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useCallDockDocumentPip } from '../use-call-dock-document-pip';

/**
 * #2740 callout 5: Chrome refuses `resizeTo` in a Document PiP without a click
 * inside it. The refused size must be applied on the next press in the PiP, not
 * silently dropped.
 */
/**
 * Like Chrome 158 (measured, #2856): the window has a frame, so `resizeTo` sets the
 * *outer* size and the inner size ends up smaller by the frame; `resizeBy` moves both.
 */
const FRAME = { width: 15, height: 41 };

function fakePipWindow(
  initial = { width: 480, height: 320 },
  options?: {
    /** Activation still alive (e.g. the share click): resizes are allowed. */
    allowAll?: boolean;
    /** Like a real browser: a resize lands later, on `flush()`. */
    deferred?: boolean;
  },
) {
  const pipDocument = document.implementation.createHTMLDocument('pip');
  let allowResize = options?.allowAll ?? false;
  const queued: Array<() => void> = [];
  const run = (op: () => void) => {
    if (options?.deferred) queued.push(op);
    else op();
  };
  const refuse = () => {
    if (!allowResize) {
      throw new DOMException(
        'resizeTo() requires user activation in document picture-in-picture',
        'NotAllowedError',
      );
    }
  };
  /** The size whenever a resize ran: what was under the pointer during a press. */
  const resizedDuring: string[] = [];
  let current = '';
  const win = {
    innerWidth: initial.width,
    innerHeight: initial.height,
    get outerWidth() {
      return win.innerWidth + FRAME.width;
    },
    get outerHeight() {
      return win.innerHeight + FRAME.height;
    },
    closed: false,
    document: pipDocument,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    close: vi.fn(),
    resizeTo: vi.fn((width: number, height: number) => {
      refuse();
      resizedDuring.push(current);
      run(() => {
        win.innerWidth = width - FRAME.width;
        win.innerHeight = height - FRAME.height;
      });
    }),
    resizeBy: vi.fn((dx: number, dy: number) => {
      refuse();
      resizedDuring.push(current);
      run(() => {
        win.innerWidth += dx;
        win.innerHeight += dy;
      });
    }),
  };
  const fire = (type: string) => {
    current = type;
    pipDocument.dispatchEvent(new Event(type));
    current = '';
  };
  return {
    win,
    resizedDuring,
    flush: () => {
      for (const op of queued.splice(0)) op();
    },
    /** A whole mouse press: activation from `pointerdown` on, then `click`. */
    press: (type: 'mouse' | 'click' | 'keydown' = 'mouse') => {
      allowResize = true;
      if (type === 'mouse') {
        fire('pointerdown');
        fire('pointerup');
        fire('click');
      } else {
        fire(type);
      }
      allowResize = false;
    },
  };
}

function installPip(win: unknown) {
  const requestWindow = vi.fn(async () => win);
  (
    window as unknown as { documentPictureInPicture: unknown }
  ).documentPictureInPicture = { requestWindow, window: null };
  return requestWindow;
}

afterEach(() => {
  cleanup();
  delete (window as { documentPictureInPicture?: unknown })
    .documentPictureInPicture;
});

describe('useCallDockDocumentPip resize', () => {
  it('applies a refused resize on the next press in the PiP', async () => {
    const { win, press } = fakePipWindow();
    (
      window as unknown as { documentPictureInPicture: unknown }
    ).documentPictureInPicture = {
      requestWindow: vi.fn(async () => win),
      window: null,
    };
    const dockRef = { current: null };
    const { result, rerender } = renderHook(
      ({ size, mode }) => useCallDockDocumentPip(dockRef, size, mode),
      {
        initialProps: {
          size: { width: 480, height: 320 },
          mode: 'call' as 'call' | 'filmstrip',
        },
      },
    );
    await act(async () => {
      await result.current.openPip();
    });

    // A share starts: the PiP should become the narrow filmstrip, but no click.
    rerender({ size: { width: 224, height: 600 }, mode: 'filmstrip' });
    expect(win.resizeTo).toHaveBeenCalled();
    expect(win.innerWidth).toBe(480);

    act(() => press());
    // The inner size, not the outer one (the frame is not taken off the content).
    expect(win.innerWidth).toBe(224);

    // Nothing pending any more: a further press does not resize again.
    win.resizeTo.mockClear();
    act(() => press());
    expect(win.resizeTo).not.toHaveBeenCalled();
  });

  /**
   * #2856 F2: Chrome at 125 % opens a 480x320 request as 482x322. That rounding was
   * taken for a missing resize, refused (no click in the PiP yet), and applied on the
   * next `pointerdown`: the window shrank by its frame under the pointer and the
   * first press (e.g. mute) was lost.
   */
  it('a new PiP off by rounding has nothing to apply on the first press', async () => {
    const { win, press } = fakePipWindow({ width: 482, height: 322 });
    installPip(win);
    const dockRef = { current: null };
    const { result } = renderHook(() =>
      useCallDockDocumentPip(dockRef, { width: 480, height: 320 }, 'call'),
    );
    await act(async () => {
      await result.current.openPip();
    });
    act(() => press());
    expect(win.resizeTo).not.toHaveBeenCalled();
    expect(win.innerWidth).toBe(482);
    expect(win.innerHeight).toBe(322);
  });

  /** Review on #2856: a relative resize read the old size while the first was in flight. */
  it('two resizes before the first lands end at the last size, not their sum', async () => {
    const { win, flush } = fakePipWindow(undefined, {
      allowAll: true,
      deferred: true,
    });
    installPip(win);
    const dockRef = { current: null };
    const { result, rerender } = renderHook(
      ({ size, mode }) => useCallDockDocumentPip(dockRef, size, mode),
      {
        initialProps: {
          size: { width: 480, height: 320 },
          mode: 'call' as 'call' | 'filmstrip',
        },
      },
    );
    await act(async () => {
      await result.current.openPip();
    });
    // A share starts, then its height settles: two resizes in the same activation.
    rerender({ size: { width: 224, height: 600 }, mode: 'filmstrip' });
    rerender({ size: { width: 240, height: 600 }, mode: 'filmstrip' });
    act(() => flush());
    expect(win.innerWidth).toBe(240);
  });

  it('applies a pending resize after the press, not under the pointer', async () => {
    const { win, press, resizedDuring } = fakePipWindow();
    installPip(win);
    const dockRef = { current: null };
    const { result, rerender } = renderHook(
      ({ size, mode }) => useCallDockDocumentPip(dockRef, size, mode),
      {
        initialProps: {
          size: { width: 480, height: 320 },
          mode: 'call' as 'call' | 'filmstrip',
        },
      },
    );
    await act(async () => {
      await result.current.openPip();
    });
    rerender({ size: { width: 224, height: 600 }, mode: 'filmstrip' });
    resizedDuring.length = 0;
    act(() => press());
    expect(win.innerWidth).toBe(224);
    /** Not on `pointerdown`/`pointerup`: the button the press started on gets its click. */
    expect(resizedDuring).toEqual(['click']);
  });

  it('does not snap a window the user resized back to the refused size', async () => {
    const { win, press } = fakePipWindow();
    (
      window as unknown as { documentPictureInPicture: unknown }
    ).documentPictureInPicture = {
      requestWindow: vi.fn(async () => win),
      window: null,
    };
    const dockRef = { current: null };
    const { result, rerender } = renderHook(
      ({ size, mode }) => useCallDockDocumentPip(dockRef, size, mode),
      {
        initialProps: {
          size: { width: 480, height: 320 },
          mode: 'call' as 'call' | 'filmstrip',
        },
      },
    );
    await act(async () => {
      await result.current.openPip();
    });
    win.resizeTo.mockClear();
    rerender({ size: { width: 224, height: 600 }, mode: 'filmstrip' });
    /** The rerender tried the resize, and the browser refused it (no activation). */
    expect(win.resizeTo).toHaveBeenCalled();
    expect(win.innerWidth).toBe(480);
    expect(win.innerHeight).toBe(320);
    // The user drags the window edge before clicking anything.
    win.innerWidth = 700;
    win.innerHeight = 500;
    win.resizeTo.mockClear();
    act(() => press());
    expect(win.resizeTo).not.toHaveBeenCalled();
    expect(win.innerWidth).toBe(700);
  });

  it.each(['click', 'keydown'] as const)(
    'also applies it on %s (touch, pen, keyboard)',
    async (type) => {
      const { win, press } = fakePipWindow();
      (
        window as unknown as { documentPictureInPicture: unknown }
      ).documentPictureInPicture = {
        requestWindow: vi.fn(async () => win),
        window: null,
      };
      const dockRef = { current: null };
      const { result, rerender } = renderHook(
        ({ size, mode }) => useCallDockDocumentPip(dockRef, size, mode),
        {
          initialProps: {
            size: { width: 480, height: 320 },
            mode: 'call' as 'call' | 'filmstrip',
          },
        },
      );
      await act(async () => {
        await result.current.openPip();
      });
      rerender({ size: { width: 224, height: 600 }, mode: 'filmstrip' });
      expect(win.innerWidth).toBe(480);
      act(() => press(type));
      expect(win.innerWidth).toBe(224);
    },
  );

  it('a closePip kept from before the PiP opened still closes the window', async () => {
    const { win } = fakePipWindow();
    (
      window as unknown as { documentPictureInPicture: unknown }
    ).documentPictureInPicture = {
      requestWindow: vi.fn(async () => win),
      window: null,
    };
    const dockRef = { current: null };
    const { result } = renderHook(() =>
      useCallDockDocumentPip(dockRef, { width: 480, height: 320 }, 'call'),
    );
    const staleClose = result.current.closePip;
    await act(async () => {
      await result.current.openPip();
    });
    act(() => staleClose());
    expect(win.close).toHaveBeenCalledTimes(1);
    expect(result.current.isOpen).toBe(false);
  });

  it('closes a window that resolves after closePip (e.g. the call ended)', async () => {
    const { win } = fakePipWindow();
    let resolveWindow: (w: typeof win) => void = () => undefined;
    (
      window as unknown as { documentPictureInPicture: unknown }
    ).documentPictureInPicture = {
      requestWindow: vi.fn(
        () =>
          new Promise<typeof win>((resolve) => {
            resolveWindow = resolve;
          }),
      ),
      window: null,
    };
    const dockRef = { current: null };
    const { result } = renderHook(() =>
      useCallDockDocumentPip(dockRef, { width: 480, height: 320 }, 'call'),
    );
    let opened: Promise<boolean> = Promise.resolve(true);
    act(() => {
      opened = result.current.openPip();
    });
    act(() => result.current.closePip());
    await act(async () => {
      resolveWindow(win);
      expect(await opened).toBe(false);
    });
    expect(win.close).toHaveBeenCalledTimes(1);
    expect(result.current.isOpen).toBe(false);
  });

  it('opens at the requested initial size (share click)', async () => {
    const { win } = fakePipWindow();
    const requestWindow = vi.fn(async () => win);
    (
      window as unknown as { documentPictureInPicture: unknown }
    ).documentPictureInPicture = { requestWindow, window: null };
    const dockRef = { current: null };
    const { result } = renderHook(() =>
      useCallDockDocumentPip(dockRef, { width: 480, height: 320 }, 'call'),
    );
    await act(async () => {
      await result.current.openPip({
        mode: 'filmstrip',
        size: { width: 224, height: 600 },
      });
    });
    expect(requestWindow).toHaveBeenCalledWith(
      expect.objectContaining({ width: 224 }),
    );
  });
});
