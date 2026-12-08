import { describe, expect, it } from 'vitest';
import type { Person } from '@hypha-platform/core/client';
import { mentionCandidatesForPersonTeam } from '../build-space-roster-mention-candidates';
import { dealChatTeamPersonIds } from '../../../pipeline/lib/deal-detail-chat';

const UNKNOWN = 'Unknown';

function person(id: number, name: string, surname: string): Person {
  return {
    id,
    name,
    surname,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
}

describe('mentionCandidatesForPersonTeam', () => {
  const vlad = person(11, 'Vlad', 'Team');
  const ada = person(22, 'Ada', 'Lovelace');
  const grok = person(33, 'Grok', 'Test');
  const spaceMembers = [vlad, ada, grok];
  const personIdToMatrixUserId = {
    11: '@vlad:example.org',
    22: '@ada:example.org',
    33: '@grok:example.org',
    44: '@unmapped-team:example.org',
  };

  it('lists the card team and skips space members who are not on it', () => {
    const rows = mentionCandidatesForPersonTeam({
      spaceMembers,
      teamPersonIds: dealChatTeamPersonIds({
        ownerId: vlad.id,
        accountManagerId: ada.id,
        teamMemberIds: [],
      }),
      personIdToMatrixUserId,
      currentUserId: '@vlad:example.org',
      unknownLabel: UNKNOWN,
    });

    expect(rows.map((row) => row.displayLabel)).toEqual(['Ada Lovelace']);
    expect(rows.some((row) => row.displayLabel === 'Grok Test')).toBe(false);
    expect(rows.some((row) => row.userId === '@vlad:example.org')).toBe(false);
  });

  it('includes a teammate the space roster has not mapped yet', () => {
    const rows = mentionCandidatesForPersonTeam({
      spaceMembers: [vlad, grok],
      teamPersonIds: [vlad.id, 44],
      personIdToMatrixUserId,
      currentUserId: '@vlad:example.org',
      unknownLabel: UNKNOWN,
    });

    expect(rows.map((row) => row.userId)).toEqual([
      '@unmapped-team:example.org',
    ]);
    expect(rows[0]?.displayLabel).toBe(UNKNOWN);
  });

  it('keeps the room label when a teammate is missing from the roster', () => {
    const rows = mentionCandidatesForPersonTeam({
      spaceMembers: [vlad],
      teamPersonIds: [vlad.id, 44],
      personIdToMatrixUserId,
      extraCandidates: [
        {
          userId: '@unmapped-team:example.org',
          displayLabel: 'Invited Teammate',
        },
      ],
      currentUserId: '@vlad:example.org',
      unknownLabel: UNKNOWN,
    });

    expect(rows.map((row) => row.displayLabel)).toEqual(['Invited Teammate']);
  });

  it('keeps invited room members who are not on the card yet', () => {
    const rows = mentionCandidatesForPersonTeam({
      spaceMembers,
      teamPersonIds: [vlad.id],
      personIdToMatrixUserId,
      extraCandidates: [
        { userId: '@invitee:example.org', displayLabel: 'Invited Peer' },
      ],
      currentUserId: '@vlad:example.org',
      unknownLabel: UNKNOWN,
    });

    expect(rows.map((row) => row.displayLabel)).toEqual(['Invited Peer']);
  });
});

describe('dealChatTeamPersonIds', () => {
  it('dedupes owner, account manager, and teammates', () => {
    expect(
      dealChatTeamPersonIds({
        ownerId: 11,
        accountManagerId: 11,
        teamMemberIds: [22, 11, 0, 22],
      }),
    ).toEqual([11, 22]);
  });
});
