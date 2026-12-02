// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useCallDockDocumentPip } from '../use-call-dock-document-pip';

/**
 * #2740 callout 5: Chrome refuses `resizeTo` in a Document PiP without a click
 * inside it. The refused size must be applied on the next press in the PiP, not
 * silently dropped.
 */
function fakePipWindow() {
  const pipDocument = document.implementation.createHTMLDocument('pip');
  let allowResize = false;
  const win = {
    innerWidth: 480,
    innerHeight: 320,
    closed: false,
    document: pipDocument,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    close: vi.fn(),
    resizeTo: vi.fn((width: number, height: number) => {
      if (!allowResize) {
        throw new DOMException(
          'resizeTo() requires user activation in document picture-in-picture',
          'NotAllowedError',
        );
      }
      win.innerWidth = width;
      win.innerHeight = height;
    }),
  };
  return {
    win,
    press: (type: 'pointerdown' | 'click' | 'keydown' = 'pointerdown') => {
      allowResize = true;
      pipDocument.dispatchEvent(new Event(type));
      allowResize = false;
    },
  };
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
    expect(win.innerWidth).toBe(224);

    // Nothing pending any more: a further press does not resize again.
    win.resizeTo.mockClear();
    act(() => press());
    expect(win.resizeTo).not.toHaveBeenCalled();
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
