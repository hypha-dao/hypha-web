// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanChatPanelTypingIndicator } from '../human-chat-panel-typing-indicator';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { name?: string }) => {
    if (key === 'typingOne') return `${values?.name} is typing`;
    return key;
  },
}));

afterEach(() => {
  cleanup();
});

describe('HumanChatPanelTypingIndicator', () => {
  it('shows the resolved name for a known member', () => {
    render(
      <HumanChatPanelTypingIndicator
        peers={[{ userId: '@ada:hypha', name: 'Ada Lovelace' }]}
      />,
    );
    expect(screen.getByTestId('human-chat-typing').textContent).toBe(
      'Ada Lovelace is typing',
    );
  });

  it('shows the generic fallback, not a raw Matrix id', () => {
    const mxid = '@prod_privy_did_privy_cmabc123:srv1294735.hstgr.cloud';
    render(
      <HumanChatPanelTypingIndicator
        peers={[{ userId: mxid, name: 'Unknown' }]}
      />,
    );
    const label = screen.getByTestId('human-chat-typing').textContent;
    expect(label).toBe('Unknown is typing');
    expect(label).not.toContain('prod_privy');
    expect(label).not.toContain(mxid);
  });
});
