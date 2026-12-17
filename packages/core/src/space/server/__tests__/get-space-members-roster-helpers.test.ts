import { describe, expect, it } from 'vitest';
import {
  appendPersonEntries,
  applyExactPersonSlugFilter,
  buildMemberEntriesFromAddresses,
  extraDelegateAddresses,
  mergeJoinEventTimesByAddress,
  retainEnergySharingMembers,
} from '../get-space-members-roster-helpers';
import type { SpaceMemberRosterEntry } from '../get-space-members-roster-helpers';
import type { Space } from '../../types';
import type { Membership } from '@hypha-platform/storage-postgres';

describe('buildMemberEntriesFromAddresses', () => {
  it('maps on-chain order to person then space entries with full membership snake fields', () => {
    const p1 = {
      id: 10,
      slug: 'alice',
      links: [],
      createdAt: new Date('2020-01-01'),
      updatedAt: new Date('2020-01-01'),
    };
    const s1 = {
      id: 20,
      title: 'Child Org',
      slug: 'child',
      description: null,
      links: [],
      categories: [],
      flags: [],
      createdAt: new Date('2020-01-02'),
      updatedAt: new Date('2020-01-02'),
      address: '0xabc',
    } as Space;

    const peopleByAddress = new Map([
      ['0x1111111111111111111111111111111111111111', p1],
    ]);
    const spacesByAddress = new Map([
      ['0x2222222222222222222222222222222222222222', s1],
    ]);
    const m: Membership = {
      id: 1,
      personId: 10,
      spaceId: 1,
      createdAt: new Date('2024-06-01'),
      updatedAt: new Date('2024-06-01'),
    };
    const membershipByPersonId = new Map<number, Membership>([[10, m]]);

    const entries = buildMemberEntriesFromAddresses({
      memberAddresses: [
        '0x1111111111111111111111111111111111111111',
        '0x2222222222222222222222222222222222222222',
      ] as const,
      peopleByAddress,
      spacesByAddress,
      membershipByPersonId,
    });

    expect(entries).toHaveLength(2);
    const first = entries[0]!;
    const second = entries[1]!;
    expect(first.member_kind).toBe('person');
    if (first.member_kind === 'person') {
      expect(first.membership).toMatchObject({
        id: 1,
        person_id: 10,
        space_id: 1,
      });
      expect(first.join_source).toBe('membership');
    }
    expect(second.member_kind).toBe('space');
  });

  it('uses joinSpace event time when memberships row is missing (UI parity)', () => {
    const addr = '0x1111111111111111111111111111111111111111';
    const p1 = {
      id: 10,
      slug: 'alice',
      links: [],
      createdAt: new Date('2020-01-01'),
      updatedAt: new Date('2020-01-01'),
    };
    const peopleByAddress = new Map([[addr, p1]]);
    const eventJoin = new Map([
      [addr.toLowerCase(), new Date('2026-04-03T09:23:14.000Z')],
    ]);

    const entries = buildMemberEntriesFromAddresses({
      memberAddresses: [addr as `0x${string}`],
      peopleByAddress,
      spacesByAddress: new Map(),
      membershipByPersonId: new Map(),
      eventJoinTimeByAddress: eventJoin,
    });

    expect(entries).toHaveLength(1);
    const e = entries[0]!;
    expect(e.member_kind).toBe('person');
    if (e.member_kind === 'person') {
      expect(e.membership).toBeNull();
      expect(e.join_source).toBe('event');
      expect(e.joined_at).toBe('2026-04-03T09:23:14.000Z');
    }
  });
});

describe('mergeJoinEventTimesByAddress', () => {
  it('keeps earliest createdAt per member address', () => {
    const map = mergeJoinEventTimesByAddress([
      {
        createdAt: new Date('2026-04-02T00:00:00.000Z'),
        parameters: { memberAddress: '0xAbC' },
      },
      {
        createdAt: new Date('2026-04-01T00:00:00.000Z'),
        parameters: { memberAddress: '0xabc' },
      },
    ]);
    expect(map.get('0xabc')?.toISOString()).toBe('2026-04-01T00:00:00.000Z');
  });
});

describe('retainEnergySharingMembers', () => {
  const person = (address: string | undefined): SpaceMemberRosterEntry => ({
    member_kind: 'person',
    membership: null,
    join_source: 'unknown',
    joined_at: null,
    person: {
      id: 1,
      address,
      links: [],
      createdAt: new Date('2020-01-01'),
      updatedAt: new Date('2020-01-01'),
    },
  });

  it('keeps people and spaces whose wallet is in the energy community', () => {
    const spaceEntry: SpaceMemberRosterEntry = {
      member_kind: 'space',
      membership: null,
      join_source: 'unknown',
      joined_at: null,
      space: {
        id: 2,
        title: 'School',
        slug: 'school',
        description: null,
        links: [],
        categories: [],
        flags: [],
        createdAt: new Date('2020-01-01'),
        updatedAt: new Date('2020-01-01'),
        address: '0xABCDEF0000000000000000000000000000000001',
      } as Space,
    };

    const kept = retainEnergySharingMembers(
      [
        person('0x1111111111111111111111111111111111111111'),
        person('0x2222222222222222222222222222222222222222'),
        person(undefined),
        spaceEntry,
      ],
      new Set([
        '0x1111111111111111111111111111111111111111',
        '0xabcdef0000000000000000000000000000000001',
      ]),
    );

    expect(kept.map((entry) => entry.member_kind)).toEqual(['person', 'space']);
  });

  it('matches energy member addresses case-insensitively', () => {
    const kept = retainEnergySharingMembers(
      [person('0xAbCdef0000000000000000000000000000000002')],
      new Set(['0xabcdef0000000000000000000000000000000002']),
    );
    expect(kept).toHaveLength(1);
  });
});

describe('applyExactPersonSlugFilter', () => {
  const person = (id: number, slug: string, name: string) => ({
    id,
    name,
    slug,
    links: [] as string[],
    createdAt: new Date('2020-01-01'),
    updatedAt: new Date('2020-01-01'),
  });

  it('keeps only the person whose slug matches exactly', () => {
    const entries = appendPersonEntries(
      [],
      [
        person(1, 'ada-lovelace', 'Ada'),
        person(2, 'ada', 'Ada Short'),
        person(3, 'grace', 'Grace'),
      ],
    );

    const kept = applyExactPersonSlugFilter(entries, ' Ada ');
    expect(
      kept.map((entry) => entry.member_kind === 'person' && entry.person.slug),
    ).toEqual(['ada']);
  });

  it('leaves the roster unchanged when no slug is given', () => {
    const entries = appendPersonEntries([], [person(2, 'ada', 'Ada')]);
    expect(applyExactPersonSlugFilter(entries, '  ')).toBe(entries);
    expect(applyExactPersonSlugFilter(entries, undefined)).toBe(entries);
  });
});

describe('extraDelegateAddresses', () => {
  it('keeps delegate wallets that are not already members', () => {
    expect(
      extraDelegateAddresses(
        ['0xAAA0000000000000000000000000000000000001'],
        [
          '0xaaa0000000000000000000000000000000000001',
          '0xBBB0000000000000000000000000000000000002',
          '0xbbb0000000000000000000000000000000000002',
        ],
      ),
    ).toEqual(['0xbbb0000000000000000000000000000000000002']);
  });

  it('keeps delegates when the member address list is empty', () => {
    expect(
      extraDelegateAddresses(
        [],
        ['0xBBB0000000000000000000000000000000000002'],
      ),
    ).toEqual(['0xbbb0000000000000000000000000000000000002']);
  });
});

describe('appendPersonEntries', () => {
  it('appends delegate-only people and skips ids already on the roster', () => {
    const member = {
      id: 10,
      name: 'Ada',
      slug: 'ada',
      links: [],
      createdAt: new Date('2020-01-01'),
      updatedAt: new Date('2020-01-01'),
    };
    const delegate = {
      id: 22,
      name: 'Grace',
      slug: 'grace',
      links: [],
      createdAt: new Date('2020-01-01'),
      updatedAt: new Date('2020-01-01'),
    };
    const entries = buildMemberEntriesFromAddresses({
      memberAddresses: ['0x1111111111111111111111111111111111111111'],
      peopleByAddress: new Map([
        ['0x1111111111111111111111111111111111111111', member],
      ]),
      spacesByAddress: new Map(),
      membershipByPersonId: new Map(),
    });

    const merged = appendPersonEntries(entries, [member, delegate]);
    expect(
      merged.map((entry) => entry.member_kind === 'person' && entry.person.id),
    ).toEqual([10, 22]);
  });

  it('returns delegates when there are no member entries', () => {
    const delegate = {
      id: 22,
      name: 'Grace',
      slug: 'grace',
      links: [],
      createdAt: new Date('2020-01-01'),
      updatedAt: new Date('2020-01-01'),
    };
    const merged = appendPersonEntries([], [delegate]);
    expect(
      merged.map((entry) => entry.member_kind === 'person' && entry.person.id),
    ).toEqual([22]);
  });
});
