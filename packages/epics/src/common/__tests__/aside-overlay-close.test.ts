import { describe, expect, it, vi } from 'vitest';
import type { MouseEvent } from 'react';

import { createAsideOverlayCloseHandler } from '../aside-overlay-close';

function clickEvent(): MouseEvent<HTMLAnchorElement> {
  return {
    preventDefault: vi.fn(),
  } as unknown as MouseEvent<HTMLAnchorElement>;
}

describe('createAsideOverlayCloseHandler', () => {
  it('pushes the close URL from an overlay child instead of history.back', () => {
    const router = {
      back: vi.fn(),
      push: vi.fn(),
      refresh: vi.fn(),
    };
    const handler = createAsideOverlayCloseHandler({
      closeUrl: '/en/dho/acme/overview',
      pathname: '/en/dho/acme/overview/space-configuration',
      router,
    });
    const event = clickEvent();
    handler(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith('/en/dho/acme/overview');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('pushes the close URL from nested settings too', () => {
    const router = {
      back: vi.fn(),
      push: vi.fn(),
      refresh: vi.fn(),
    };
    const handler = createAsideOverlayCloseHandler({
      closeUrl: '/en/dho/acme/overview',
      pathname: '/en/dho/acme/overview/select-settings-action',
      router,
    });
    handler(clickEvent());
    expect(router.push).toHaveBeenCalledWith('/en/dho/acme/overview');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('refreshes when already on the close URL', () => {
    const router = {
      back: vi.fn(),
      push: vi.fn(),
      refresh: vi.fn(),
    };
    const handler = createAsideOverlayCloseHandler({
      closeUrl: '/en/dho/acme/overview',
      pathname: '/en/dho/acme/overview',
      router,
    });
    handler(clickEvent());
    expect(router.refresh).toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});
