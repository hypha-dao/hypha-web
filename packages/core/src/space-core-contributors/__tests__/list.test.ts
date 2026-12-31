import { describe, expect, it } from 'vitest';
import {
  parseCoreContributorDetailOrigin,
  spaceCoreContributorDetailBackHref,
  spaceCoreContributorDetailHref,
  spaceCoreContributorsHref,
} from '../href';
import {
  countCoreContributorsForList,
  groupCoreContributorsForList,
  groupPastCoreContributorsByPerson,
  parseCoreContributorListStatus,
  roleMatchesCoreContributorListStatus,
  selectRecentlyActiveCoreContributors,
  sortCoreContributorRolesForHistory,
} from '../list';
import type { CoreContributorRecord } from '../types';

function person(id: number, slug: string): CoreContributorRecord['person'] {
  return {
    id,
    slug,
    name: `Person${id}`,
    surname: 'Member',
    nickname: null,
    avatarUrl: null,
    address: `0x${id.toString().padStart(40, '0')}`,
  };
}

function role(input: {
  id: number;
  personId: number;
  title: string;
  status?: CoreContributorRecord['status'];
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt?: string;
}): CoreContributorRecord {
  return {
    id: input.id,
    spaceId: 1,
    spaceSlug: 'demo',
    documentId: input.id,
    documentSlug: `core-${input.id}`,
    person: person(input.personId, `person-${input.personId}`),
    roleTitle: input.title,
    durationValue: 6,
    durationUnit: 'months',
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [{ amount: '100', token: 'USDC' }],
    responsibilities: ['Host calls'],
    status: input.status ?? 'active',
    startsAt:
      input.startsAt === undefined
        ? '2026-01-01T00:00:00.000Z'
        : input.startsAt,
    endsAt:
      input.endsAt === undefined ? '2026-07-01T00:00:00.000Z' : input.endsAt,
    creatorPersonId: 1,
    createdAt: input.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    origin: { kind: 'app', clientLabel: null },
  };
}

const mixed: CoreContributorRecord[] = [
  role({ id: 1, personId: 1, title: 'Steward' }),
  role({
    id: 2,
    personId: 2,
    title: 'Facilitator',
    status: 'expired',
    startsAt: '2025-01-01T00:00:00.000Z',
    endsAt: '2025-07-01T00:00:00.000Z',
  }),
  role({
    id: 3,
    personId: 3,
    title: 'Proposed steward',
    status: 'proposed',
  }),
  role({
    id: 4,
    personId: 2,
    title: 'Earlier facilitator',
    status: 'expired',
    startsAt: '2024-01-01T00:00:00.000Z',
    endsAt: '2024-06-01T00:00:00.000Z',
  }),
  role({
    id: 5,
    personId: 4,
    title: 'Rejected steward',
    status: 'rejected',
  }),
];

describe('parseCoreContributorListStatus', () => {
  it('defaults unknown and missing values to active', () => {
    expect(parseCoreContributorListStatus(undefined)).toBe('active');
    expect(parseCoreContributorListStatus(null)).toBe('active');
    expect(parseCoreContributorListStatus('')).toBe('active');
    expect(parseCoreContributorListStatus('proposed')).toBe('active');
    expect(parseCoreContributorListStatus('expired')).toBe('active');
    expect(parseCoreContributorListStatus('past')).toBe('past');
    expect(parseCoreContributorListStatus('all')).toBe('all');
  });
});

describe('groupPastCoreContributorsByPerson', () => {
  it('omits proposed and rejected, groups people, and sorts newest-ended first', () => {
    const cards = groupPastCoreContributorsByPerson(mixed);
    expect(cards.map((card) => card.person.slug)).toEqual(['person-2']);
    expect(cards[0]?.roles.map((row) => row.roleTitle)).toEqual([
      'Facilitator',
      'Earlier facilitator',
    ]);
  });

  it('orders people by the newest ended role, not by first appearance', () => {
    const cards = groupPastCoreContributorsByPerson([
      role({
        id: 10,
        personId: 10,
        title: 'Old steward',
        status: 'expired',
        endsAt: '2024-01-01T00:00:00.000Z',
      }),
      role({
        id: 11,
        personId: 11,
        title: 'Recent steward',
        status: 'expired',
        endsAt: '2026-06-01T00:00:00.000Z',
      }),
    ]);
    expect(cards.map((card) => card.person.slug)).toEqual([
      'person-11',
      'person-10',
    ]);
  });
});

describe('countCoreContributorsForList', () => {
  it('counts the cards each filter lists: people, not roles', () => {
    // Person 2 has two ended roles and is one Past card. Proposed and
    // rejected roles are in no filter.
    expect(countCoreContributorsForList(mixed)).toEqual({
      active: 1,
      past: 1,
      all: 2,
    });
  });

  it('matches the length of what each filter renders', () => {
    const rows = [
      ...mixed,
      role({ id: 6, personId: 1, title: 'Second active role' }),
      role({ id: 7, personId: 5, title: 'Host' }),
      // Person 1 also has an ended role: a card under Active and under Past.
      role({
        id: 8,
        personId: 1,
        title: 'Earlier steward',
        status: 'expired',
        endsAt: '2025-01-01T00:00:00.000Z',
      }),
    ];
    const counts = countCoreContributorsForList(rows);
    expect(counts).toEqual({ active: 2, past: 2, all: 4 });
    for (const status of ['active', 'past', 'all'] as const) {
      const shown = groupCoreContributorsForList(rows, status);
      expect(counts[status]).toBe(shown.active.length + shown.past.length);
    }
  });

  it('is all zeros when there are no roles, or only proposed and rejected ones', () => {
    const zeros = { active: 0, past: 0, all: 0 };
    expect(countCoreContributorsForList([])).toEqual(zeros);
    expect(
      countCoreContributorsForList(
        mixed.filter(
          (row) => row.status === 'proposed' || row.status === 'rejected',
        ),
      ),
    ).toEqual(zeros);
  });
});

describe('groupCoreContributorsForList', () => {
  it('active tab is active-only; past tab is expired-only; all is active then past', () => {
    expect(groupCoreContributorsForList(mixed, 'active').active).toHaveLength(
      1,
    );
    expect(groupCoreContributorsForList(mixed, 'active').past).toHaveLength(0);

    const past = groupCoreContributorsForList(mixed, 'past');
    expect(past.active).toHaveLength(0);
    expect(past.past).toHaveLength(1);

    const all = groupCoreContributorsForList(mixed, 'all');
    expect(all.active.map((card) => card.person.slug)).toEqual(['person-1']);
    expect(all.past.map((card) => card.person.slug)).toEqual(['person-2']);
  });
});

describe('sortCoreContributorRolesForHistory', () => {
  it('sorts every status newest-start first, falling back to createdAt', () => {
    const sorted = sortCoreContributorRolesForHistory([
      role({
        id: 1,
        personId: 1,
        title: 'Oldest',
        status: 'expired',
        startsAt: '2024-01-01T00:00:00.000Z',
      }),
      role({
        id: 2,
        personId: 1,
        title: 'No start',
        status: 'proposed',
        startsAt: null,
        createdAt: '2025-06-01T00:00:00.000Z',
      }),
      role({
        id: 3,
        personId: 1,
        title: 'Newest',
        status: 'active',
        startsAt: '2026-03-01T00:00:00.000Z',
      }),
    ]);
    expect(sorted.map((row) => row.roleTitle)).toEqual([
      'Newest',
      'No start',
      'Oldest',
    ]);
  });
});

describe('selectRecentlyActiveCoreContributors', () => {
  const steward = role({ id: 1, personId: 1, title: 'Steward' });
  const facilitator = role({ id: 2, personId: 2, title: 'Facilitator' });
  const treasurer = role({ id: 3, personId: 3, title: 'Treasurer' });
  const scribe = role({ id: 4, personId: 4, title: 'Scribe' });
  const four = [steward, facilitator, treasurer, scribe];

  const slugs = (cards: { person: { slug: string } }[]) =>
    cards.map((card) => card.person.slug);

  it('keeps the two people who posted an update most recently, newest first', () => {
    const cards = selectRecentlyActiveCoreContributors(four, {
      1: '2026-06-10T09:00:00.000Z',
      2: '2026-06-15T10:00:00.000Z',
      3: '2026-06-15T11:59:00.000Z',
      4: '2026-06-01T00:00:00.000Z',
    });
    expect(slugs(cards)).toEqual(['person-3', 'person-2']);
    expect(cards.map((card) => card.latestUpdateAt)).toEqual([
      '2026-06-15T11:59:00.000Z',
      '2026-06-15T10:00:00.000Z',
    ]);
  });

  it('puts people with no update after everyone who has one', () => {
    const cards = selectRecentlyActiveCoreContributors(
      four,
      { 4: '2020-01-01T00:00:00.000Z' },
      4,
    );
    expect(slugs(cards)).toEqual([
      'person-4',
      'person-1',
      'person-2',
      'person-3',
    ]);
    expect(cards.map((card) => card.latestUpdateAt)).toEqual([
      '2020-01-01T00:00:00.000Z',
      null,
      null,
      null,
    ]);
  });

  it('breaks equal update times by person id, whatever order the roles arrive in', () => {
    const sameTime = {
      1: '2026-06-15T10:00:00.000Z',
      2: '2026-06-15T10:00:00.000Z',
      3: '2026-06-15T10:00:00.000Z',
      4: '2026-06-15T10:00:00.000Z',
    };
    const expected = ['person-1', 'person-2', 'person-3', 'person-4'];
    expect(
      slugs(selectRecentlyActiveCoreContributors(four, sameTime, 4)),
    ).toEqual(expected);
    expect(
      slugs(
        selectRecentlyActiveCoreContributors(
          [scribe, facilitator, steward, treasurer],
          sameTime,
          4,
        ),
      ),
    ).toEqual(expected);
  });

  it('orders the no-update group by person id, whatever order the roles arrive in', () => {
    const expected = ['person-1', 'person-2'];
    for (const activity of [undefined, null, {}]) {
      expect(
        slugs(selectRecentlyActiveCoreContributors(four, activity)),
      ).toEqual(expected);
      expect(
        slugs(
          selectRecentlyActiveCoreContributors(
            [treasurer, scribe, facilitator, steward],
            activity,
          ),
        ),
      ).toEqual(expected);
    }
  });

  it('reads an unparseable update time as no update', () => {
    const cards = selectRecentlyActiveCoreContributors([steward, facilitator], {
      1: 'not-a-date',
      2: '2026-06-15T10:00:00.000Z',
    });
    expect(slugs(cards)).toEqual(['person-2', 'person-1']);
    expect(cards[1]?.latestUpdateAt).toBeNull();
  });

  it('considers active roles only, even when a past contributor posted last', () => {
    const cards = selectRecentlyActiveCoreContributors(mixed, {
      1: '2026-01-01T00:00:00.000Z',
      2: '2026-06-15T10:00:00.000Z',
      3: '2026-06-15T11:00:00.000Z',
      4: '2026-06-15T12:00:00.000Z',
    });
    expect(slugs(cards)).toEqual(['person-1']);
    expect(
      selectRecentlyActiveCoreContributors(
        mixed.filter((row) => row.status !== 'active'),
        { 2: '2026-06-15T10:00:00.000Z' },
      ),
    ).toEqual([]);
  });

  it('shows one card for a person with several active roles', () => {
    const cards = selectRecentlyActiveCoreContributors(
      [steward, role({ id: 9, personId: 1, title: 'Host' }), facilitator],
      { 1: '2026-06-15T10:00:00.000Z' },
    );
    expect(slugs(cards)).toEqual(['person-1', 'person-2']);
    expect(cards[0]?.roles.map((row) => row.roleTitle)).toEqual([
      'Steward',
      'Host',
    ]);
  });

  it('follows the limit it is given', () => {
    expect(selectRecentlyActiveCoreContributors(four, {}, 3)).toHaveLength(3);
    expect(selectRecentlyActiveCoreContributors(four, {}, 0)).toEqual([]);
    expect(selectRecentlyActiveCoreContributors([steward], {})).toHaveLength(1);
  });
});

describe('roleMatchesCoreContributorListStatus', () => {
  it('omitted and all keep every status; past is expired only', () => {
    const expired = role({
      id: 1,
      personId: 1,
      title: 'Past',
      status: 'expired',
    });
    const proposed = role({
      id: 2,
      personId: 1,
      title: 'Proposed',
      status: 'proposed',
    });
    expect(roleMatchesCoreContributorListStatus(expired, undefined)).toBe(true);
    expect(roleMatchesCoreContributorListStatus(proposed, 'all')).toBe(true);
    expect(roleMatchesCoreContributorListStatus(expired, 'past')).toBe(true);
    expect(roleMatchesCoreContributorListStatus(proposed, 'past')).toBe(false);
    expect(roleMatchesCoreContributorListStatus(expired, 'active')).toBe(false);
  });
});

describe('spaceCoreContributorsHref', () => {
  it('omits the status query for Active and sets it for Past and All', () => {
    expect(spaceCoreContributorsHref('en', 'vault-test')).toBe(
      '/en/dho/vault-test/core-contributors',
    );
    expect(spaceCoreContributorsHref('en', 'vault-test', 'past')).toBe(
      '/en/dho/vault-test/core-contributors?status=past',
    );
    expect(spaceCoreContributorsHref('en', 'vault-test', 'all')).toBe(
      '/en/dho/vault-test/core-contributors?status=all',
    );
  });
});

describe('spaceCoreContributorDetailHref', () => {
  it('is the bare page for the overview widget and for shared links', () => {
    expect(spaceCoreContributorDetailHref('en', 'vault-test', 'ada')).toBe(
      '/en/dho/vault-test/core-contributors/person/ada',
    );
  });

  it('says it came from the list, and from which tab, on the list cards', () => {
    expect(
      spaceCoreContributorDetailHref('en', 'vault-test', 'ada', 'active'),
    ).toBe('/en/dho/vault-test/core-contributors/person/ada?from=list');
    expect(
      spaceCoreContributorDetailHref('en', 'vault-test', 'ada', 'past'),
    ).toBe(
      '/en/dho/vault-test/core-contributors/person/ada?from=list&status=past',
    );
    expect(
      spaceCoreContributorDetailHref('en', 'vault-test', 'ada', 'all'),
    ).toBe(
      '/en/dho/vault-test/core-contributors/person/ada?from=list&status=all',
    );
  });

  it('keeps the person slug encoded apart from the query', () => {
    expect(
      spaceCoreContributorDetailHref('en', 'vault-test', 'a b?c', 'past'),
    ).toBe(
      '/en/dho/vault-test/core-contributors/person/a%20b%3Fc?from=list&status=past',
    );
  });
});

describe('parseCoreContributorDetailOrigin', () => {
  const overview = { from: 'overview' };

  it('is the overview for a direct visit', () => {
    expect(parseCoreContributorDetailOrigin({})).toEqual(overview);
    expect(
      parseCoreContributorDetailOrigin({ from: null, status: null }),
    ).toEqual(overview);
  });

  it('is the list, on the tab named, when the list says so', () => {
    expect(parseCoreContributorDetailOrigin({ from: 'list' })).toEqual({
      from: 'list',
      status: 'active',
    });
    expect(
      parseCoreContributorDetailOrigin({ from: 'list', status: 'active' }),
    ).toEqual({ from: 'list', status: 'active' });
    expect(
      parseCoreContributorDetailOrigin({ from: 'list', status: 'past' }),
    ).toEqual({ from: 'list', status: 'past' });
    expect(
      parseCoreContributorDetailOrigin({ from: 'list', status: 'all' }),
    ).toEqual({ from: 'list', status: 'all' });
  });

  it('is the overview for any `from` it does not know', () => {
    for (const from of [
      '',
      'overview',
      'LIST',
      'list ',
      'lists',
      'widget',
      '/en/dho/other-space/overview',
      'https://example.com',
      '//example.com',
      'javascript:alert(1)',
    ]) {
      expect(
        parseCoreContributorDetailOrigin({ from, status: 'past' }),
      ).toEqual(overview);
    }
  });

  it('ignores a tab without a known `from`', () => {
    expect(parseCoreContributorDetailOrigin({ status: 'past' })).toEqual(
      overview,
    );
    expect(parseCoreContributorDetailOrigin({ status: 'all' })).toEqual(
      overview,
    );
  });

  it('falls back to the Active tab for a tab it does not know', () => {
    for (const status of ['', 'expired', 'ALL', 'https://example.com']) {
      expect(
        parseCoreContributorDetailOrigin({ from: 'list', status }),
      ).toEqual({ from: 'list', status: 'active' });
    }
  });

  it('takes the first value when a parameter is repeated', () => {
    expect(
      parseCoreContributorDetailOrigin({
        from: ['list', 'nope'],
        status: ['past', 'all'],
      }),
    ).toEqual({ from: 'list', status: 'past' });
    expect(
      parseCoreContributorDetailOrigin({ from: ['nope', 'list'] }),
    ).toEqual(overview);
    expect(parseCoreContributorDetailOrigin({ from: [] })).toEqual(overview);
  });
});

describe('spaceCoreContributorDetailBackHref', () => {
  it('leads to the space overview by default and for the overview origin', () => {
    expect(spaceCoreContributorDetailBackHref('en', 'vault-test')).toBe(
      '/en/dho/vault-test/overview',
    );
    expect(
      spaceCoreContributorDetailBackHref('en', 'vault-test', {
        from: 'overview',
      }),
    ).toBe('/en/dho/vault-test/overview');
  });

  it('leads back to the list on the tab that was open', () => {
    expect(
      spaceCoreContributorDetailBackHref('en', 'vault-test', {
        from: 'list',
        status: 'active',
      }),
    ).toBe('/en/dho/vault-test/core-contributors');
    expect(
      spaceCoreContributorDetailBackHref('en', 'vault-test', {
        from: 'list',
        status: 'past',
      }),
    ).toBe('/en/dho/vault-test/core-contributors?status=past');
    expect(
      spaceCoreContributorDetailBackHref('en', 'vault-test', {
        from: 'list',
        status: 'all',
      }),
    ).toBe('/en/dho/vault-test/core-contributors?status=all');
  });

  it('round-trips: a list card leads to a page whose back link is that list tab', () => {
    for (const status of ['active', 'past', 'all'] as const) {
      const cardHref = spaceCoreContributorDetailHref(
        'en',
        'vault-test',
        'ada',
        status,
      );
      const query = new URL(cardHref, 'https://app.example').searchParams;
      const origin = parseCoreContributorDetailOrigin({
        from: query.get('from'),
        status: query.get('status'),
      });
      expect(
        spaceCoreContributorDetailBackHref('en', 'vault-test', origin),
      ).toBe(spaceCoreContributorsHref('en', 'vault-test', status));
    }
  });

  it('never leaves the space, whatever the query held', () => {
    const origin = parseCoreContributorDetailOrigin({
      from: 'https://example.com',
      status: '//example.com',
    });
    expect(spaceCoreContributorDetailBackHref('en', 'vault-test', origin)).toBe(
      '/en/dho/vault-test/overview',
    );
  });
});
