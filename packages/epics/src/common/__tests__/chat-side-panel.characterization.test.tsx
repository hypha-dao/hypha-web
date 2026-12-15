// @vitest-environment jsdom

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let mockPathname = '/en/dho/alpha/overview';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useParams: () =>
    mockPathname.includes('/dho/alpha') ? { id: 'alpha' } : ({} as object),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

/** Only the locale list is read here; the package index also loads the Next middleware. */
vi.mock('@hypha-platform/i18n', () => ({
  routing: { locales: ['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'] },
}));

import { PanelProviders, PanelWrapLayout } from '../panel-wrap-layout';

/**
 * Characterization: the main app's right column (chat panel only, no AI
 * panel). The page sits in a scroll inset; the panel is a closed off-canvas
 * sidebar on the right, with a resize handle, around the panel content.
 */
function renderRightOnly(pathname: string) {
  mockPathname = pathname;
  return renderToStaticMarkup(
    <PanelProviders>
      <PanelWrapLayout
        right={{ content: <div data-testid="chat-panel">chat panel</div> }}
      >
        <main data-testid="page">page</main>
      </PanelWrapLayout>
    </PanelProviders>,
  );
}

describe('main-app right column (characterization)', () => {
  it('puts the page in the scroll inset and the panel in a right off-canvas sidebar', () => {
    const html = renderRightOnly('/en/dho/alpha/overview');
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const page = doc.querySelector('[data-testid="page"]');
    expect(page).not.toBeNull();

    const sidebar = doc.querySelector('[data-side="right"]');
    expect(sidebar).not.toBeNull();
    expect(sidebar?.getAttribute('data-state')).toBe('collapsed');
    expect(sidebar?.getAttribute('data-collapsible')).toBe('offcanvas');
    expect(sidebar?.getAttribute('data-variant')).toBe('sidebar');
    expect(sidebar?.querySelector('[data-testid="chat-panel"]')).not.toBeNull();
    expect(sidebar?.contains(page as Node)).toBe(false);

    const inset = doc.querySelector('#hypha-screen-share-main-content');
    expect(inset?.contains(page as Node)).toBe(true);
    expect(inset?.className).toContain('overflow-y-auto');

    const fixed = sidebar?.querySelector('[data-sidebar-fixed]');
    expect(fixed?.className).toContain('right-0');
    expect(fixed?.className).toContain('z-[50]');

    const wrapper = doc.querySelector('[data-sidebar="wrapper"]');
    expect(wrapper?.getAttribute('style')).toContain('--sidebar-width:320px');
    expect(wrapper?.contains(page as Node)).toBe(true);
    expect(wrapper?.contains(sidebar as Node)).toBe(true);
  });

  it('shows no chat column where the chat icon is absent', () => {
    const html = renderRightOnly('/en/profile/someone');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('[data-testid="page"]')).not.toBeNull();
    expect(doc.querySelector('[data-testid="chat-panel"]')).toBeNull();
  });
});
