import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const findDeals = vi.fn();
const findDeal = vi.fn();
const readConfig = vi.fn();
vi.mock('../../data-access/pipeline', () => ({
  findDealsBySpaceId: (_r: unknown, ...a: unknown[]) => findDeals(...a),
  findDealById: (_r: unknown, ...a: unknown[]) => findDeal(...a),
  readPipelineConfig: (_r: unknown, ...a: unknown[]) => readConfig(...a),
}));
const findPeople = vi.fn();
vi.mock('../../data-access/members', () => ({
  findPeopleByIds: (_r: unknown, ...a: unknown[]) => findPeople(...a),
}));
const decide = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decide(...a),
}));

import { listDeals } from '../list-deals';
import { getDeal } from '../get-deal';
import { getPipelineConfig } from '../get-pipeline-config';
import { presentDeal } from '../pipeline-present';
import { DEFAULT_PIPELINE_CONFIG } from '../../pipeline/pipeline-config';
import type { Deal } from '../../pipeline/types';

const TEST_CHANNEL_ID = 'test-channel';
const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
    ...over,
  } as never);
const ctx = { actor: caller(), channelId: TEST_CHANNEL_ID };
const membership = {
  readMembership: async () => ({ isMember: true, isDelegate: false }),
};

const deal = (over: Partial<Deal> = {}): Deal => ({
  id: 42,
  spaceId: 5,
  ownerId: 7,
  title: 'Wind farm',
  pipelineSwimlane: 'Sales',
  pipelineStatus: 'Identified',
  status: 'active',
  priority: 'medium',
  value: 10_000,
  currency: '€',
  country: 'NL',
  region: 'Benelux',
  contacts: [
    {
      firstName: 'Ada',
      lastName: 'Lovelace',
      role: 'Decision Maker',
      email: 'ada@secret.example',
      mobile: '+3100000000',
      isPrimary: true,
    },
  ],
  contactPerson: 'Ada',
  contactEmail: 'ada@secret.example',
  linkedinUrl: 'https://linkedin.com/in/ada',
  contactUrl: null,
  teamMemberIds: [8],
  accountManagerId: 8,
  successRate: null,
  nextAction: 'Call next week',
  nextActionDate: '2026-12-20',
  notes: 'See https://evil.example/x',
  tags: ['energy'],
  blocked: false,
  blockerReason: null,
  submissionDeadline: null,
  fundingRateSme: null,
  maxProjectSize: null,
  expectedPartners: null,
  isConsortiumLead: null,
  eligibleCountries: [],
  callReference: null,
  programme: null,
  eligibilityNotes: null,
  chatRoomId: '!room:matrix.example',
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-15T00:00:00.000Z'),
  ...over,
});

const people = new Map([
  [
    7,
    {
      id: 7,
      address: '0x1',
      slug: 'ada',
      name: 'Ada',
      surname: 'Lovelace',
      nickname: null,
    },
  ],
  [
    8,
    {
      id: 8,
      address: '0x2',
      slug: 'charles',
      name: 'Charles',
      surname: 'Babbage',
      nickname: null,
    },
  ],
]);

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({
    id: 5,
    slug: 'alpha',
    web3SpaceId: 50,
    pipelineEnabled: true,
  });
  decide.mockResolvedValue({ outcome: 'full' });
  readConfig.mockResolvedValue(DEFAULT_PIPELINE_CONFIG);
  findPeople.mockResolvedValue([...people.values()]);
  findDeals.mockResolvedValue([deal()]);
  findDeal.mockResolvedValue(deal());
});

describe('presentDeal', () => {
  it('omits emails, phones, person ids and room ids; names people by handle', () => {
    const presented = presentDeal(
      deal(),
      'alpha',
      DEFAULT_PIPELINE_CONFIG,
      people,
    );
    expect(presented).toMatchObject({
      dealId: 42,
      title: 'Wind farm',
      track: 'Sales',
      stage: 'Identified',
      owner: { handle: 'ada', name: 'Ada Lovelace' },
      accountManager: { handle: 'charles', name: 'Charles Babbage' },
      contacts: [
        {
          firstName: 'Ada',
          lastName: 'Lovelace',
          role: 'Decision Maker',
          isPrimary: true,
        },
      ],
    });
    expect(presented.contacts[0]).not.toHaveProperty('email');
    expect(presented).not.toHaveProperty('contactEmail');
    expect(presented).not.toHaveProperty('chatRoomId');
    const text = JSON.stringify(presented);
    expect(text).not.toContain('ada@secret.example');
    expect(text).not.toContain('+3100000000');
    expect(text).not.toContain('!room:matrix.example');
  });
});

describe('listDeals', () => {
  it('pages after filtering and names people by handle', async () => {
    findDeals.mockResolvedValue([deal(), deal({ id: 43, title: 'Second' })]);
    const r = await listDeals(
      { spaceSlug: 'alpha', paging: { offset: 1, limit: 1 } },
      ctx,
      membership,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.total).toBe(2);
    expect(r.data.items).toHaveLength(1);
    expect(r.data.items[0]?.dealId).toBe(43);
    expect(r.data.items[0]?.owner).toEqual({
      handle: 'ada',
      name: 'Ada Lovelace',
    });
    expect(JSON.stringify(r.data)).not.toContain('ada@secret.example');
  });

  it('a space with Pipeline off is not found, and spends no listing', async () => {
    findSpace.mockResolvedValue({
      id: 5,
      slug: 'alpha',
      web3SpaceId: 50,
      pipelineEnabled: false,
    });
    expect(
      await listDeals({ spaceSlug: 'alpha' }, ctx, membership),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(findDeals).not.toHaveBeenCalled();
  });

  it('a space the caller cannot see is not found, and spends no listing', async () => {
    decide.mockResolvedValue({
      outcome: 'none',
      failure: { code: 'not_found', message: 'x' },
    });
    expect(
      await listDeals({ spaceSlug: 'alpha' }, ctx, membership),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(findDeals).not.toHaveBeenCalled();
  });

  it('a visible space the caller does not belong to is forbidden', async () => {
    expect(
      await listDeals({ spaceSlug: 'alpha' }, ctx, {
        readMembership: async () => ({
          isMember: false,
          isDelegate: false,
        }),
      }),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(findDeals).not.toHaveBeenCalled();
  });

  it('mine and owner together are invalid before listing', async () => {
    expect(
      await listDeals(
        { spaceSlug: 'alpha', mine: true, owner: 'ada' },
        ctx,
        membership,
      ),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'owner' });
    expect(findDeals).not.toHaveBeenCalled();
  });
});

describe('getDeal', () => {
  it('returns the deal in the space, without emails', async () => {
    const r = await getDeal(
      { spaceSlug: 'alpha', dealId: 42 },
      ctx,
      membership,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.dealId).toBe(42);
    expect(r.data.title).toBe('Wind farm');
    expect(JSON.stringify(r.data)).not.toContain('ada@secret.example');
  });

  it('a missing deal is not found', async () => {
    findDeal.mockResolvedValue(null);
    expect(
      await getDeal({ spaceSlug: 'alpha', dealId: 99 }, ctx, membership),
    ).toMatchObject({ ok: false, code: 'not_found' });
  });
});

describe('getPipelineConfig', () => {
  it('returns tracks and stages in order, without person ids', async () => {
    const r = await getPipelineConfig({ spaceSlug: 'alpha' }, ctx, membership);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.tracks[0]).toMatchObject({ slug: 'Sales', name: 'Sales' });
    expect(r.data.stages.find((s) => s.slug === 'Won')?.terminal).toBe('won');
    expect(r.data.stages.find((s) => s.slug === 'Lost')?.terminal).toBe('lost');
    expect(JSON.stringify(r.data)).not.toMatch(/chatRoomId|"id":/);
  });
});
