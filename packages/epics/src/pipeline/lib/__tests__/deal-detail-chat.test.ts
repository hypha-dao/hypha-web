import { describe, expect, it } from 'vitest';
import {
  dealChatTeamPersonIds,
  shouldClosePipelineDetailChat,
} from '../deal-detail-chat';

describe('shouldClosePipelineDetailChat', () => {
  it('closes only the discussion opened for this item', () => {
    expect(
      shouldClosePipelineDetailChat({
        mode: 'coherence',
        channel: 'pipeline',
        chatSlug: '42',
        dealId: 42,
      }),
    ).toBe(true);
    expect(
      shouldClosePipelineDetailChat({
        mode: 'coherence',
        channel: 'signal',
        chatSlug: '42',
        dealId: 42,
      }),
    ).toBe(false);
    expect(
      shouldClosePipelineDetailChat({
        mode: 'space',
        channel: 'pipeline',
        chatSlug: '42',
        dealId: 42,
      }),
    ).toBe(false);
    expect(
      shouldClosePipelineDetailChat({
        mode: 'coherence',
        channel: 'pipeline',
        chatSlug: '43',
        dealId: 42,
      }),
    ).toBe(false);
  });
});

describe('dealChatTeamPersonIds', () => {
  it('is the owner, account manager, and teammates', () => {
    expect(
      dealChatTeamPersonIds({
        ownerId: 7,
        accountManagerId: 8,
        teamMemberIds: [9, 8],
      }),
    ).toEqual([7, 8, 9]);
  });
});
