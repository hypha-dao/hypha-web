// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanChatPanelMessageBubble } from '../human-chat-panel-message-bubble';

vi.mock('next-intl', () => ({
  useTranslations:
    () => (key: string, values?: { time?: string; date?: string }) => {
      if (values?.time) {
        return [values.date, values.time].filter(Boolean).join(' ');
      }
      if (key === 'you') return 'You';
      return key;
    },
  useFormatter: () => ({
    dateTime: () => '',
    number: () => '',
  }),
}));

vi.mock('@hypha-platform/core/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@hypha-platform/core/client')
  >();
  return {
    ...actual,
    useMatrix: () => ({ client: null }),
    usePersonBySub: () => ({ person: null, isLoading: false }),
    useUserPrivyIdByMatrixId: () => ({
      privyUserId: undefined,
      isLoading: false,
    }),
  };
});

vi.mock('../human-chat-panel-message-overflow', () => ({
  HumanChatPanelMessageOverflow: ({
    children,
  }: {
    children: (slot: null) => React.ReactNode;
  }) => children(null),
  pushRecentChatReaction: () => undefined,
}));

vi.mock('../human-chat-panel-emoji-picker', () => ({
  HumanChatPanelEmojiPicker: ({ children }: { children: React.ReactNode }) =>
    children,
}));

afterEach(() => {
  cleanup();
});

const sentAt = new Date(2026, 5, 15, 11, 32, 0, 0);

function renderMessage(grouped: boolean) {
  render(
    <HumanChatPanelMessageBubble
      grouped={grouped}
      isTouchComposer
      receiptStatus="read"
      message={{
        id: 'event-sentinel',
        role: 'member',
        senderName: 'Ada Lovelace',
        senderMatrixId: '@ada:hypha',
        timestamp: sentAt,
        parts: [{ type: 'text', text: 'grouped-body-sentinel' }],
      }}
    />,
  );
}

describe('HumanChatPanelMessageBubble grouping', () => {
  it('keeps the avatar and name on the first message of a block', () => {
    renderMessage(false);
    expect(
      screen.getByTestId('chat-message').getAttribute('data-message-group'),
    ).toBe('start');
    expect(screen.getByTestId('chat-message-avatar')).toBeTruthy();
    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByText('grouped-body-sentinel')).toBeTruthy();
    expect(screen.getByTestId('chat-message-receipt-read')).toBeTruthy();
    expect(screen.queryByTestId('chat-message-group-time')).toBeNull();
  });

  it('hides the avatar and name on a continuation and keeps the time and receipt', () => {
    renderMessage(true);
    const row = screen.getByTestId('chat-message');
    expect(row.getAttribute('data-message-group')).toBe('continuation');
    expect(screen.queryByTestId('chat-message-avatar')).toBeNull();
    expect(screen.getByText('grouped-body-sentinel')).toBeTruthy();

    const gutter = screen.getByTestId('chat-message-group-time');
    const clock = gutter.querySelector('time');
    expect(clock?.textContent).toMatch(/32/);
    expect(clock?.className).toContain('opacity-0');
    expect(clock?.className).toContain('group-hover/message:opacity-100');
    expect(
      gutter.querySelector('[data-testid="chat-message-receipt-read"]'),
    ).toBeTruthy();

    const accessibleName = row.querySelector('.sr-only')?.textContent ?? '';
    expect(accessibleName).toContain('Ada Lovelace');
    expect(accessibleName).toMatch(/32/);
  });
});
