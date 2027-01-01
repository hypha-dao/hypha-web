// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HOME_SIGNAL_SORT_KEY,
  useHomeSignalSort,
} from '../use-home-signal-sort';

describe('useHomeSignalSort', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('starts on latest activity', () => {
    const { result } = renderHook(() => useHomeSignalSort());
    expect(result.current[0]).toBe('activity');
  });

  it('shares a choice between the widget and the SEE ALL page while both are open', () => {
    const widget = renderHook(() => useHomeSignalSort());
    const page = renderHook(() => useHomeSignalSort());
    act(() => widget.result.current[1]('newest'));
    expect(widget.result.current[0]).toBe('newest');
    expect(page.result.current[0]).toBe('newest');
    act(() => page.result.current[1]('activity'));
    expect(widget.result.current[0]).toBe('activity');
  });

  it('keeps the choice for the tab: a page opened later starts on it', () => {
    const widget = renderHook(() => useHomeSignalSort());
    act(() => widget.result.current[1]('newest'));
    widget.unmount();
    expect(window.sessionStorage.getItem(HOME_SIGNAL_SORT_KEY)).toBe('newest');
    const page = renderHook(() => useHomeSignalSort());
    expect(page.result.current[0]).toBe('newest');
  });

  it('falls back to latest activity for a stored value it does not know', () => {
    window.sessionStorage.setItem(HOME_SIGNAL_SORT_KEY, 'deadline');
    const { result } = renderHook(() => useHomeSignalSort());
    expect(result.current[0]).toBe('activity');
  });

  it('still switches, for as long as the page is open, when the browser refuses storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { result } = renderHook(() => useHomeSignalSort());
    act(() => result.current[1]('newest'));
    expect(result.current[0]).toBe('newest');
    act(() => result.current[1]('activity'));
    expect(result.current[0]).toBe('activity');
  });
});
