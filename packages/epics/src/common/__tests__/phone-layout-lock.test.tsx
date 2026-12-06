// @vitest-environment jsdom
import { cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_LAYOUT_MODE_KEY, writeAppLayoutMode } from '../app-layout-mode';

const viewport = vi.hoisted(() => ({
  phone: false as boolean | undefined,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/en/dho/hypha/overview',
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));

vi.mock('../member-intelligence-swr', () => ({
  useMemberIntelligence: () => ({ data: undefined }),
}));

vi.mock('@hypha-platform/ui', async () => {
  const actual = await vi.importActual<typeof import('@hypha-platform/ui')>(
    '@hypha-platform/ui',
  );
  return {
    ...actual,
    useIsMobile: () => viewport.phone,
  };
});

import { LayoutContextSwitch } from '../layout-context-switch';
import { useAppLayoutMode } from '../use-app-layout-mode';

describe('phone layout lock', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    };
    vi.stubGlobal('localStorage', storage);
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: storage,
    });
  });

  afterEach(() => {
    cleanup();
    viewport.phone = false;
    writeAppLayoutMode('complete');
    vi.unstubAllGlobals();
  });

  it('hides the layout switch on a phone', () => {
    viewport.phone = true;
    const view = render(<LayoutContextSwitch />);
    expect(view.queryByRole('button', { name: /layoutMenu/ })).toBeNull();
  });

  it('keeps the layout switch from iPad width up', () => {
    viewport.phone = false;
    const view = render(<LayoutContextSwitch />);
    expect(view.getByRole('button', { name: /layoutMenu/ })).toBeTruthy();
  });

  it('uses Focus on a phone and leaves the stored layout alone', () => {
    localStorage.setItem(APP_LAYOUT_MODE_KEY, 'complete');
    viewport.phone = true;
    const { result } = renderHook(() => useAppLayoutMode());
    expect(result.current).toBe('focus');
    expect(localStorage.getItem(APP_LAYOUT_MODE_KEY)).toBe('complete');
  });

  it('keeps the stored layout from iPad width up', () => {
    localStorage.setItem(APP_LAYOUT_MODE_KEY, 'expanded');
    viewport.phone = false;
    const { result } = renderHook(() => useAppLayoutMode());
    expect(result.current).toBe('expanded');
  });
});
