import { describe, expect, it } from 'vitest';
import {
  groupActiveCoreContributorsByPerson,
  type CoreContributorRecord,
} from '../types';

function person(
  id: number,
  slug: string,
  name: string,
): CoreContributorRecord['person'] {
  return {
    id,
    slug,
    name,
    surname: 'Member',
    nickname: null,
    avatarUrl: null,
    address: `0x${id.toString().padStart(40, '0')}`,
  };
}

function role(
  id: number,
  personId: number,
  title: string,
  status: CoreContributorRecord['status'] = 'active',
): CoreContributorRecord {
  return {
    id,
    spaceId: 1,
    spaceSlug: 'demo',
    documentId: id,
    documentSlug: `core-${id}`,
    person: person(personId, `person-${personId}`, `Person${personId}`),
    roleTitle: title,
    durationValue: 6,
    durationUnit: 'months',
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [{ amount: '100', token: 'USDC' }],
    responsibilities: ['Host calls'],
    status,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2026-07-01T00:00:00.000Z',
    creatorPersonId: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    origin: { kind: 'app', clientLabel: null },
  };
}

describe('groupActiveCoreContributorsByPerson', () => {
  it('keeps two, three, and four people as separate cards', () => {
    const two = groupActiveCoreContributorsByPerson([
      role(1, 1, 'Steward'),
      role(2, 2, 'Facilitator'),
    ]);
    expect(two).toHaveLength(2);

    const three = groupActiveCoreContributorsByPerson([
      role(1, 1, 'Steward'),
      role(2, 2, 'Facilitator'),
      role(3, 3, 'Treasurer'),
    ]);
    expect(three).toHaveLength(3);

    const four = groupActiveCoreContributorsByPerson([
      role(1, 1, 'Steward'),
      role(2, 2, 'Facilitator'),
      role(3, 3, 'Treasurer'),
      role(4, 4, 'Scribe'),
    ]);
    expect(four.map((card) => card.person.slug)).toEqual([
      'person-1',
      'person-2',
      'person-3',
      'person-4',
    ]);
  });

  it('omits proposed roles and merges two active roles for one person', () => {
    const cards = groupActiveCoreContributorsByPerson([
      role(1, 1, 'Steward'),
      role(2, 1, 'Facilitator'),
      role(3, 2, 'Treasurer', 'proposed'),
    ]);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.roles.map((row) => row.roleTitle)).toEqual([
      'Steward',
      'Facilitator',
    ]);
  });
});
