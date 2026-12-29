import { describe, expect, it } from 'vitest';
import { packDealNote } from '../deal-note';
import { filterDeals } from '../filter-deals';
import type { Deal } from '../types';

function makeDeal(overrides: Partial<Deal> = {}): Deal {
  return {
    id: 1,
    spaceId: 1,
    ownerId: 1,
    title: 'Acme deal',
    pipelineSwimlane: 'Sales',
    pipelineStatus: 'Identified',
    status: 'active',
    priority: 'medium',
    value: 1000,
    currency: '€',
    country: 'NL',
    region: 'Benelux',
    contacts: [],
    contactPerson: null,
    contactEmail: null,
    linkedinUrl: null,
    contactUrl: null,
    teamMemberIds: [],
    accountManagerId: null,
    successRate: null,
    nextAction: null,
    nextActionDate: null,
    notes: null,
    tags: ['pilot'],
    blocked: false,
    blockerReason: null,
    submissionDeadline: '2026-08-01',
    fundingRateSme: null,
    maxProjectSize: null,
    expectedPartners: null,
    isConsortiumLead: null,
    eligibleCountries: [],
    callReference: null,
    programme: null,
    eligibilityNotes: null,
    chatRoomId: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

describe('filterDeals', () => {
  const deals = [
    makeDeal({
      id: 1,
      title: 'Amsterdam sales',
      country: 'NL',
      region: 'Benelux',
      accountManagerId: 5,
    }),
    makeDeal({
      id: 2,
      title: 'UK grant',
      pipelineSwimlane: 'Grants',
      country: 'GB',
      region: 'UK',
      status: 'on_hold',
      priority: 'high',
      submissionDeadline: null,
      tags: ['urgent'],
    }),
    makeDeal({
      id: 3,
      title: 'Global partner',
      pipelineSwimlane: 'Partners',
      country: null,
      region: 'Global',
      status: 'won',
    }),
    makeDeal({
      id: 4,
      title: 'REScoop.eu',
      pipelineSwimlane: 'Partners',
      country: 'EU',
      region: 'European Union',
    }),
  ];

  it('returns all deals when filters are empty', () => {
    expect(filterDeals(deals, {})).toHaveLength(4);
  });

  it('filters by swimlane', () => {
    expect(filterDeals(deals, { swimlane: 'Sales' }).map((d) => d.id)).toEqual([
      1,
    ]);
  });

  it('filters by region', () => {
    expect(filterDeals(deals, { region: 'UK' }).map((d) => d.id)).toEqual([2]);
  });

  it('filters by country case-insensitively', () => {
    expect(filterDeals(deals, { country: 'nl' }).map((d) => d.id)).toEqual([1]);
    expect(filterDeals(deals, { country: 'GB' }).map((d) => d.id)).toEqual([2]);
    expect(filterDeals(deals, { country: 'eu' }).map((d) => d.id)).toEqual([4]);
  });

  it('filters by deal status', () => {
    expect(filterDeals(deals, { status: 'on_hold' }).map((d) => d.id)).toEqual([
      2,
    ]);
  });

  it('filters by priority', () => {
    expect(filterDeals(deals, { priority: 'high' }).map((d) => d.id)).toEqual([
      2,
    ]);
  });

  it('filters by hasDeadline', () => {
    expect(filterDeals(deals, { hasDeadline: true }).map((d) => d.id)).toEqual([
      1, 3, 4,
    ]);
    expect(filterDeals(deals, { hasDeadline: false }).map((d) => d.id)).toEqual(
      [2],
    );
  });

  it('filters by account manager', () => {
    expect(
      filterDeals(deals, { accountManagerId: 5 }).map((d) => d.id),
    ).toEqual([1]);
    expect(filterDeals(deals, { accountManagerId: 99 })).toHaveLength(0);
  });

  it('filters by tag', () => {
    expect(filterDeals(deals, { tag: 'urgent' }).map((d) => d.id)).toEqual([2]);
  });

  it('filters by search query across title and country', () => {
    expect(filterDeals(deals, { q: 'grant' }).map((d) => d.id)).toEqual([2]);
    // 'gb' appears only in deal 2's country field, so this isolates
    // country matching from title/region matches.
    expect(filterDeals(deals, { q: 'gb' }).map((d) => d.id)).toEqual([2]);
  });

  it('treats empty filter arrays as no filter', () => {
    expect(filterDeals(deals, { country: [] })).toHaveLength(4);
    expect(filterDeals(deals, { swimlane: [] })).toHaveLength(4);
    expect(filterDeals(deals, { status: [] })).toHaveLength(4);
  });

  it('searches the note text and attachment name, not the storage marker', () => {
    const packed = packDealNote('Solar roof quote', {
      images: [],
      documents: [
        {
          name: 'quote.pdf',
          url: 'https://cdn.example/quote.pdf',
        },
      ],
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    });
    const withNote = [makeDeal({ id: 9, notes: packed })];
    expect(filterDeals(withNote, { q: 'solar' })).toHaveLength(1);
    expect(filterDeals(withNote, { q: 'quote.pdf' })).toHaveLength(1);
    expect(filterDeals(withNote, { q: 'youtu.be' })).toHaveLength(1);
    expect(
      filterDeals(withNote, { q: 'hypha-deal-note-attachments' }),
    ).toHaveLength(0);
  });

  it('combines multiple filters', () => {
    expect(
      filterDeals(deals, {
        swimlane: 'Sales',
        region: 'Benelux',
        country: 'NL',
        status: 'active',
      }).map((d) => d.id),
    ).toEqual([1]);
  });
});
