import { describe, expect, it } from 'vitest';
import {
  dealChatTeamPersonIds,
  pipelineDealLookupSpaceSlug,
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

describe('pipelineDealLookupSpaceSlug', () => {
  it('prefers the thread space over the route when opening from Messages', () => {
    expect(
      pipelineDealLookupSpaceSlug({
        isPipelineThread: true,
        pipelineDealId: 145,
        coherenceSpaceSlug: 'sandbox',
        spaceSlug: 'hypha',
      }),
    ).toBe('sandbox');
  });

  it('falls back to the route slug when the thread did not carry a space', () => {
    expect(
      pipelineDealLookupSpaceSlug({
        isPipelineThread: true,
        pipelineDealId: 145,
        coherenceSpaceSlug: '  ',
        spaceSlug: 'hypha',
      }),
    ).toBe('hypha');
  });

  it('is undefined when the thread is not a pipeline deal', () => {
    expect(
      pipelineDealLookupSpaceSlug({
        isPipelineThread: false,
        pipelineDealId: 145,
        coherenceSpaceSlug: 'sandbox',
        spaceSlug: 'hypha',
      }),
    ).toBeUndefined();
    expect(
      pipelineDealLookupSpaceSlug({
        isPipelineThread: true,
        pipelineDealId: Number.NaN,
        coherenceSpaceSlug: 'sandbox',
        spaceSlug: 'hypha',
      }),
    ).toBeUndefined();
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
