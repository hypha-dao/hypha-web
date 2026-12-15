// @vitest-environment jsdom

import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import { ChatSidePanel } from '../chat-side-panel';

/**
 * On a phone the chat panel is a sheet. Escape closes it, except while a
 * composer overlay (emoji picker, colon autocomplete) is open: that overlay
 * takes the key.
 */
describe('ChatSidePanel: Escape on a phone', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 375,
    });
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as typeof window.matchMedia;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
  });

  const renderOpen = (onOpenChange: (open: boolean) => void) =>
    act(() => {
      root.render(
        <ChatSidePanel
          open
          onOpenChange={onOpenChange}
          width="320px"
          panel={<p>chat</p>}
        >
          <main>page</main>
        </ChatSidePanel>,
      );
    });

  const pressEscape = () =>
    act(() => {
      document.dispatchEvent(
        // A real key press is cancelable; the guard relies on preventDefault.
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

  it('renders the panel as a sheet', () => {
    renderOpen(() => {});
    expect(document.body.textContent).toContain('chat');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('a composer overlay keeps the sheet open; without one, Escape closes it', () => {
    const onOpenChange = vi.fn();
    renderOpen(onOpenChange);

    const overlay = document.createElement('div');
    overlay.setAttribute('data-hypha-emoji-picker', '');
    document.body.appendChild(overlay);
    pressEscape();
    expect(onOpenChange).not.toHaveBeenCalled();

    overlay.remove();
    pressEscape();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
