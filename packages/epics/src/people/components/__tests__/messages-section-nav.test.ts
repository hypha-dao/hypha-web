import { describe, expect, it } from 'vitest';

import {
  buildMessagesSectionNavItems,
  isMessagesSectionNavActive,
  isMessagesSectionPath,
} from '../messages-section-nav';

describe('messages section nav', () => {
  it('includes Archived next to Messages and Suggestions', () => {
    const items = buildMessagesSectionNavItems('/en/messages');
    expect(items.map((item) => [item.key, item.href])).toEqual([
      ['messages', '/en/messages'],
      ['suggestions', '/en/messages/suggestions'],
      ['archived', '/en/messages/archived'],
    ]);
  });

  it('stays off a space Messages screen', () => {
    expect(isMessagesSectionPath('/en/messages')).toBe(true);
    expect(isMessagesSectionPath('/en/messages/suggestions')).toBe(true);
    expect(isMessagesSectionPath('/en/connections')).toBe(true);
    expect(isMessagesSectionPath('/en/dho/hypha/messages')).toBe(false);
  });

  it('does not treat /archived as the Messages tab', () => {
    const items = buildMessagesSectionNavItems('/en/messages');
    const messages = items.find((item) => item.key === 'messages');
    const archived = items.find((item) => item.key === 'archived');
    expect(
      messages && isMessagesSectionNavActive(messages, '/en/messages'),
    ).toBe(true);
    expect(
      messages && isMessagesSectionNavActive(messages, '/en/messages/archived'),
    ).toBe(false);
    expect(
      archived && isMessagesSectionNavActive(archived, '/en/messages/archived'),
    ).toBe(true);
  });
});
