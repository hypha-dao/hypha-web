// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installStaleDeploymentListeners,
  staleDeployment,
  useBlockAutoReload,
  useConfirmPageLeave,
} from '../stale-deployment-client';

/** Whether the browser would ask before leaving. */
function asks(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const useCall = ({ up }: { up: boolean }) => {
  useBlockAutoReload(up);
  useConfirmPageLeave(up);
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useConfirmPageLeave (#2736)', () => {
  it('asks only while active', () => {
    const { rerender, unmount } = renderHook(useCall, {
      initialProps: { up: false },
    });
    expect(asks()).toBe(false);
    rerender({ up: true });
    expect(asks()).toBe(true);
    rerender({ up: false });
    expect(asks()).toBe(false);
    rerender({ up: true });
    unmount();
    expect(asks()).toBe(false);
  });

  it('does not ask for work in progress alone', () => {
    renderHook(() => useBlockAutoReload(true));
    expect(asks()).toBe(false);
  });

  it('keeps one listener when the tab is also stale, until both are over', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const uninstall = installStaleDeploymentListeners();
    const { rerender } = renderHook(useCall, { initialProps: { up: true } });
    staleDeployment.handleError(
      new Error('Server Action "40abc" was not found on the server. '),
    );
    expect(staleDeployment.getStatus()).toBe('banner');
    expect(asks()).toBe(true);
    expect(
      add.mock.calls.filter(([type]) => type === 'beforeunload'),
    ).toHaveLength(1);
    uninstall();
    expect(asks()).toBe(true);
    rerender({ up: false });
    expect(asks()).toBe(false);
  });
});
