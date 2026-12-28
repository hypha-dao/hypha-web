import { describe, expect, it } from 'vitest';

import { labelInboxSpaces } from '../message-inbox-labels';

describe('labelInboxSpaces', () => {
  it('names the ecosystem root without listing rooms the member is not in', () => {
    const labeled = labelInboxSpaces(
      [
        {
          id: 1,
          slug: 'hypha',
          title: 'Hypha',
          parentId: null,
          chatRoomId: '!root:hs',
          logoUrl: null,
          web3SpaceId: 1,
        },
        {
          id: 2,
          slug: 'hypha-platform',
          title: 'Hypha Platform',
          parentId: 1,
          chatRoomId: '!space:hs',
          logoUrl: null,
          web3SpaceId: 2,
        },
      ],
      new Set([2]),
    );
    expect(labeled).toEqual([
      {
        id: 2,
        slug: 'hypha-platform',
        title: 'Hypha Platform',
        parentId: 1,
        chatRoomId: '!space:hs',
        logoUrl: null,
        web3SpaceId: 2,
        rootSlug: 'hypha',
        rootTitle: 'Hypha',
      },
    ]);
  });

  it('uses the ecosystem root mark when the child space has none', () => {
    const [space] = labelInboxSpaces(
      [
        {
          id: 1,
          slug: 'hypha',
          title: 'Hypha',
          parentId: null,
          chatRoomId: '!root:hs',
          logoUrl: 'https://example.com/hypha.png',
          web3SpaceId: 1,
        },
        {
          id: 2,
          slug: 'hypha-energy',
          title: 'Hypha Energy',
          parentId: 1,
          chatRoomId: '!energy:hs',
          logoUrl: null,
          web3SpaceId: 2,
        },
      ],
      new Set([2]),
    );
    expect(space?.logoUrl).toBe('https://example.com/hypha.png');
    expect(space?.rootSlug).toBe('hypha');
  });

  it('stops at the last known parent', () => {
    const [space] = labelInboxSpaces([
      {
        id: 4,
        slug: 'circle',
        title: 'Circle',
        parentId: 99,
        chatRoomId: null,
        logoUrl: null,
        web3SpaceId: null,
      },
    ]);
    expect(space?.rootSlug).toBe('circle');
    expect(space?.rootTitle).toBe('Circle');
  });
});
