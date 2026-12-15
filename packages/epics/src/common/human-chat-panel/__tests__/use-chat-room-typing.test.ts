import { describe, expect, it, vi } from 'vitest';

import {
  typingPeerDisplayName,
  typingPeersFromUserIds,
} from '../use-chat-room-typing';

const PROD_MXID = '@prod_privy_did_privy_cmabc123:srv1294735.hstgr.cloud';
const SHORT_PROD = '@prod_privy…abc123:srv1294735.hstgr.cloud';

describe('typingPeerDisplayName', () => {
  it('shows the resolved Hypha name for a known member', () => {
    expect(
      typingPeerDisplayName(
        PROD_MXID,
        () => 'Ada Lovelace',
        PROD_MXID,
        'Unknown',
      ),
    ).toBe('Ada Lovelace');
  });

  it('uses the generic fallback, never the raw Matrix id, for an unknown member', () => {
    expect(
      typingPeerDisplayName(PROD_MXID, () => SHORT_PROD, PROD_MXID, 'Unknown'),
    ).toBe('Unknown');
    expect(
      typingPeerDisplayName(PROD_MXID, () => '', PROD_MXID, 'Unknown'),
    ).toBe('Unknown');
  });
});

describe('typingPeersFromUserIds', () => {
  it('skips self and resolves display names', () => {
    const getMember = vi.fn((userId: string) =>
      userId === '@vlad:hypha'
        ? ({ name: 'Vlad From Room' } as { name: string })
        : null,
    );
    const client = {
      getUserId: () => '@me:hypha',
      getRoom: () => ({ getMember }),
    } as never;

    const peers = typingPeersFromUserIds(
      client,
      '!room:hypha',
      ['@me:hypha', '@vlad:hypha', '@alex:hypha'],
      (id) => (id === '@alex:hypha' ? 'Alex' : ''),
    );

    expect(peers).toEqual([
      { userId: '@alex:hypha', name: 'Alex' },
      { userId: '@vlad:hypha', name: 'Vlad From Room' },
    ]);
  });

  it('never paints a bridged Matrix id as the typing name', () => {
    const client = {
      getUserId: () => '@me:hypha',
      getRoom: () => ({
        getMember: () => ({ name: PROD_MXID }),
      }),
    } as never;

    const peers = typingPeersFromUserIds(
      client,
      '!room:hypha',
      [PROD_MXID],
      () => SHORT_PROD,
      'Unknown',
    );

    expect(peers).toEqual([{ userId: PROD_MXID, name: 'Unknown' }]);
    expect(peers[0]?.name).not.toMatch(/prod_privy|@/);
  });
});
