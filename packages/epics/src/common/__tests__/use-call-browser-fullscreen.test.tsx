// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CALL_FULLSCREEN_HIDDEN_EXIT_WINDOW_MS } from '../call-browser-fullscreen';
import { useCallBrowserFullscreen } from '../use-call-browser-fullscreen';

let fullscreenElement: Element | null = null;
let visibility: DocumentVisibilityState = 'visible';
const requestFullscreen = vi.fn();
const exitFullscreen = vi.fn();

function setFullscreen(el: Element | null) {
  fullscreenElement = el;
  document.dispatchEvent(new Event('fullscreenchange'));
}

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  fullscreenElement = null;
  visibility = 'visible';
  Object.defineProperty(document, 'fullscreenEnabled', {
    configurable: true,
    get: () => true,
  });
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => fullscreenElement,
  });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  requestFullscreen.mockReset().mockImplementation(async () => {
    setFullscreen(document.documentElement);
  });
  exitFullscreen.mockReset().mockImplementation(async () => {
    setFullscreen(null);
  });
  document.documentElement.requestFullscreen =
    requestFullscreen as unknown as typeof document.documentElement.requestFullscreen;
  document.exitFullscreen =
    exitFullscreen as unknown as typeof document.exitFullscreen;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useCallBrowserFullscreen', () => {
  it('enters fullscreen on the page root and reports it', async () => {
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true }),
    );
    expect(result.current.isSupported).toBe(true);
    await act(async () => {
      expect(await result.current.enter()).toBe(true);
    });
    expect(requestFullscreen).toHaveBeenCalledWith({ navigationUI: 'hide' });
    expect(result.current.isActive).toBe(true);
  });

  it('falls back quietly when the browser refuses', async () => {
    requestFullscreen.mockRejectedValueOnce(new TypeError('not granted'));
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true }),
    );
    await act(async () => {
      expect(await result.current.enter()).toBe(false);
    });
    expect(result.current.isActive).toBe(false);
  });

  it('Esc (exit with the page still visible) reports a member exit and does not arm', async () => {
    const onMemberExit = vi.fn();
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true, onMemberExit }),
    );
    await act(async () => {
      await result.current.enter();
    });
    vi.useFakeTimers();
    act(() => setFullscreen(null));
    expect(result.current.isActive).toBe(false);
    expect(onMemberExit).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(CALL_FULLSCREEN_HIDDEN_EXIT_WINDOW_MS);
    });
    expect(onMemberExit).toHaveBeenCalledTimes(1);
    expect(result.current.isArmed).toBe(false);

    act(() => {
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
  });

  it('a tab switch is not reported as a member exit', async () => {
    const onMemberExit = vi.fn();
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true, onMemberExit }),
    );
    await act(async () => {
      await result.current.enter();
    });
    vi.useFakeTimers();
    act(() => {
      setFullscreen(null);
      setVisibility('hidden');
      vi.advanceTimersByTime(CALL_FULLSCREEN_HIDDEN_EXIT_WINDOW_MS * 2);
    });
    expect(onMemberExit).not.toHaveBeenCalled();
    expect(result.current.isArmed).toBe(true);
  });

  it('our own exit() is not reported as a member exit', async () => {
    const onMemberExit = vi.fn();
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true, onMemberExit }),
    );
    await act(async () => {
      await result.current.enter();
    });
    vi.useFakeTimers();
    await act(async () => {
      result.current.exit();
    });
    act(() => {
      vi.advanceTimersByTime(CALL_FULLSCREEN_HIDDEN_EXIT_WINDOW_MS * 2);
    });
    expect(onMemberExit).not.toHaveBeenCalled();
  });

  it('a tab switch arms fullscreen for the next click after coming back', async () => {
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true }),
    );
    await act(async () => {
      await result.current.enter();
    });
    act(() => {
      setFullscreen(null);
      setVisibility('hidden');
    });
    expect(result.current.isArmed).toBe(true);

    act(() => setVisibility('visible'));
    await act(async () => {
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
    expect(result.current.isActive).toBe(true);
    expect(result.current.isArmed).toBe(false);
  });

  it('a click on a view control disarms instead of re-entering', async () => {
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true }),
    );
    await act(async () => {
      await result.current.enter();
    });
    act(() => {
      setFullscreen(null);
      setVisibility('hidden');
    });
    act(() => setVisibility('visible'));

    const button = document.createElement('button');
    button.setAttribute('data-call-fullscreen-rearm-skip', '');
    document.body.appendChild(button);
    act(() => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    button.remove();
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(result.current.isArmed).toBe(false);
  });

  it('keeps the re-entry armed while paused (automatic PiP), and applies it after', async () => {
    const { result, rerender } = renderHook(
      ({ rearmPaused }) =>
        useCallBrowserFullscreen({ rearmAllowed: true, rearmPaused }),
      { initialProps: { rearmPaused: false } },
    );
    await act(async () => {
      await result.current.enter();
    });
    act(() => {
      setFullscreen(null);
      setVisibility('hidden');
    });
    rerender({ rearmPaused: true });
    act(() => setVisibility('visible'));
    act(() => {
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(result.current.isArmed).toBe(true);

    rerender({ rearmPaused: false });
    await act(async () => {
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
  });

  it('does not arm when the call is no longer maximized', async () => {
    const { result, rerender } = renderHook(
      ({ rearmAllowed }) => useCallBrowserFullscreen({ rearmAllowed }),
      { initialProps: { rearmAllowed: true } },
    );
    await act(async () => {
      await result.current.enter();
    });
    act(() => {
      setFullscreen(null);
      setVisibility('hidden');
    });
    rerender({ rearmAllowed: false });
    expect(result.current.isArmed).toBe(false);
  });

  it('exit() leaves only fullscreen it entered, and is not treated as a tab switch', async () => {
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true }),
    );
    act(() => result.current.exit());
    expect(exitFullscreen).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.enter();
    });
    await act(async () => {
      result.current.exit();
    });
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    act(() => setVisibility('hidden'));
    expect(result.current.isArmed).toBe(false);
  });

  it('ignores fullscreen it did not enter (e.g. a video elsewhere)', () => {
    const { result } = renderHook(() =>
      useCallBrowserFullscreen({ rearmAllowed: true }),
    );
    const video = document.createElement('video');
    act(() => setFullscreen(video));
    expect(result.current.isActive).toBe(false);
    act(() => {
      setFullscreen(null);
      setVisibility('hidden');
    });
    expect(result.current.isArmed).toBe(false);
  });
});
