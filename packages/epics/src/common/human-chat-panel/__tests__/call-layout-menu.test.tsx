// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanChatPanelCallLayoutMenu } from '../human-chat-panel-call-layout-menu';

/**
 * #2597 review: the layout picker in every window. Its menu renders inside the bar (the window
 * the call is in, the PiP included), with the short list in the compact windows.
 */

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

afterEach(cleanup);

const options = () =>
  Array.from(document.querySelectorAll('[data-call-layout-option]')).map((el) =>
    el.getAttribute('data-call-layout-option'),
  );

describe('call layout picker', () => {
  it('large windows list every layout; compact ones the short list', () => {
    const { unmount } = render(
      <HumanChatPanelCallLayoutMenu
        mode="camera"
        value="auto"
        onValueChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(options()).toEqual([
      'auto',
      'mycelium',
      'grid',
      'speaker',
      'sidebar',
      'focus',
    ]);
    unmount();
    render(
      <HumanChatPanelCallLayoutMenu
        mode="share"
        scope="compact"
        value="auto"
        onValueChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(options()).toEqual(['auto', 'shareStrip', 'focus']);
  });

  it('renders its menu in place (not portalled); fixed to the window in the PiP', () => {
    const { container } = render(
      <HumanChatPanelCallLayoutMenu
        mode="camera"
        scope="compact"
        value="grid"
        onValueChange={vi.fn()}
        pip
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    const menu = screen.getByRole('menu');
    expect(container.contains(menu)).toBe(true);
    expect(menu.className).toContain('fixed');
  });

  it('a pick (even of the current layout) calls back and closes; Esc closes without leaking', () => {
    const onValueChange = vi.fn();
    render(
      <HumanChatPanelCallLayoutMenu
        mode="camera"
        scope="compact"
        value="grid"
        onValueChange={onValueChange}
      />,
    );
    const trigger = screen.getByRole('button');
    fireEvent.click(trigger);
    fireEvent.click(
      screen.getByRole('menuitemradio', { name: /callLayoutGrid/ }),
    );
    expect(onValueChange).toHaveBeenCalledWith('grid');
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(screen.getByRole('menu')).toBeTruthy();
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    window.removeEventListener('keydown', onWindowKey);
    expect(screen.queryByRole('menu')).toBeNull();
    /** The stage leaves a tile focus on a window Esc: the menu's Esc must not reach it. */
    expect(onWindowKey).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it('ArrowDown on the trigger of a menu opened by a click moves focus into it', () => {
    render(
      <HumanChatPanelCallLayoutMenu
        mode="camera"
        scope="compact"
        value="speaker"
        onValueChange={vi.fn()}
      />,
    );
    const trigger = screen.getByRole('button');
    fireEvent.click(trigger);
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('menuitemradio', { name: /callLayoutSpeaker/ }),
    );
  });
});
