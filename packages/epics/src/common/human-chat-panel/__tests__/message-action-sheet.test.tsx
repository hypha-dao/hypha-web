// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HumanChatPanelMessageOverflow } from '../human-chat-panel-message-overflow';
import { MESSAGE_LONG_PRESS_MS } from '../message-long-press';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));

vi.mock('@hypha-platform/core/client', () => ({
  stripMatrixReplyFallback: (value: string) => value,
  replacePlainTextMatrixMxidsWithLabels: (value: string) => value,
}));

vi.mock('../human-chat-panel-emoji-mart-surface', () => ({
  HumanChatPanelEmojiMartSurface: () => null,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/en/messages',
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));

function renderMessage({
  touch,
  onReply = vi.fn(),
}: {
  touch: boolean;
  onReply?: () => void;
}) {
  render(
    <HumanChatPanelMessageOverflow
      roomId="!room:example"
      messageId="message-sentinel"
      isTouchComposer={touch}
      onReply={onReply}
      message={{ parts: [{ type: 'text', text: 'Hello from the test' }] }}
    >
      {() => <div data-testid="message-row">Hello from the test</div>}
    </HumanChatPanelMessageOverflow>,
  );
  return { onReply };
}

if (typeof window.PointerEvent === 'undefined') {
  class HyphaPointerEvent extends MouseEvent {
    pointerId: number;
    pointerType: string;
    isPrimary: boolean;

    constructor(
      type: string,
      params: MouseEventInit & {
        pointerId?: number;
        pointerType?: string;
        isPrimary?: boolean;
      } = {},
    ) {
      super(type, params);
      this.pointerId = params.pointerId ?? 1;
      this.pointerType = params.pointerType ?? '';
      this.isPrimary = params.isPrimary ?? true;
    }
  }

  Object.defineProperty(window, 'PointerEvent', {
    configurable: true,
    writable: true,
    value: HyphaPointerEvent,
  });
}

async function longPressMessage() {
  const row = screen.getByTestId('message-row');
  fireEvent.pointerDown(row, {
    pointerType: 'touch',
    pointerId: 1,
    clientX: 24,
    clientY: 24,
    isPrimary: true,
  });
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, MESSAGE_LONG_PRESS_MS + 30);
    });
  });
  fireEvent.pointerUp(row, {
    pointerType: 'touch',
    pointerId: 1,
    clientX: 24,
    clientY: 24,
  });
}

describe('phone message actions', () => {
  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  afterEach(() => {
    cleanup();
  });

  it('slides the actions up from the bottom of the screen after a press', async () => {
    const { onReply } = renderMessage({ touch: true });

    expect(screen.queryByRole('dialog')).toBeNull();

    await longPressMessage();

    const sheet = screen.getByRole('dialog', { name: 'moreButton' });
    expect(sheet.className).toContain('bottom-0');
    expect(sheet.className).toContain('slide-in-from-bottom');
    expect(screen.getByTestId('chat-message-actions-sheet')).toBe(sheet);

    fireEvent.click(screen.getByRole('menuitem', { name: 'contextReply' }));

    expect(onReply).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the desktop menu off the bottom of the screen', async () => {
    renderMessage({ touch: false });

    await longPressMessage();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('chat-message-actions-sheet')).toBeNull();
  });
});
