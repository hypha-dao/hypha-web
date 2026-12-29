import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const insertDeal = vi.fn();
const findDeal = vi.fn();
const updateDeal = vi.fn();
const removeDeal = vi.fn();
const readConfig = vi.fn();
vi.mock('../../data-access/pipeline', () => ({
  createDeal: (_r: unknown, ...a: unknown[]) => insertDeal(...a),
  findDealById: (_r: unknown, ...a: unknown[]) => findDeal(...a),
  updateDealById: (_r: unknown, ...a: unknown[]) => updateDeal(...a),
  deleteDealById: (_r: unknown, ...a: unknown[]) => removeDeal(...a),
  readPipelineConfig: (_r: unknown, ...a: unknown[]) => readConfig(...a),
}));
const findPeople = vi.fn();
vi.mock('../../data-access/members', () => ({
  findPeopleByIds: (_r: unknown, ...a: unknown[]) => findPeople(...a),
}));

import { createDeal } from '../create-deal';
import { updateDeal as patchDeal } from '../update-deal';
import { deleteDeal } from '../delete-deal';
import { mcpClientOrigin } from '../../origin';
import { DEFAULT_PIPELINE_CONFIG } from '../../pipeline/pipeline-config';
import type { Deal } from '../../pipeline/types';

const TEST_CHANNEL_ID = 'test-channel';
const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: {
      clientId: 'https://client.example/meta.json',
      scopes: ['spaces:read', 'pipeline:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
    ...over,
  } as never);
const ctx = (c = caller()) => ({
  actor: c,
  channelId: TEST_CHANNEL_ID,
  origin: mcpClientOrigin({
    clientId: 'https://client.example/meta.json',
    clientName: 'Example AI',
  }),
});
const take = vi.fn();
const deps = () => ({ rateLimiter: { take } });

const deal = (over: Partial<Deal> = {}): Deal => ({
  id: 42,
  spaceId: 5,
  ownerId: 7,
  title: 'Wind farm',
  pipelineSwimlane: 'Sales',
  pipelineStatus: 'Identified',
  status: 'active',
  priority: 'medium',
  value: 0,
  currency: '€',
  country: null,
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
  tags: [],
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
  chatRoomId: null,
  createdAt: new Date('2026-12-15T00:00:00.000Z'),
  updatedAt: new Date('2026-12-15T00:00:00.000Z'),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({
    id: 5,
    slug: 'alpha',
    web3SpaceId: 50,
    pipelineEnabled: true,
  });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  readConfig.mockResolvedValue(DEFAULT_PIPELINE_CONFIG);
  findPeople.mockResolvedValue([
    {
      id: 7,
      address: '0x1',
      slug: 'ada',
      name: 'Ada',
      surname: 'Lovelace',
      nickname: null,
    },
  ]);
  insertDeal.mockResolvedValue(deal());
  findDeal.mockResolvedValue(deal());
  updateDeal.mockResolvedValue(deal({ pipelineStatus: 'Qualified' }));
  removeDeal.mockResolvedValue(undefined);
});

describe('createDeal', () => {
  it('creates as a member with pipeline:write and spends the create budget', async () => {
    const r = await createDeal(
      {
        spaceSlug: 'alpha',
        title: '  Wind farm  ',
        track: 'Sales',
        stage: 'Identified',
      },
      ctx(),
      deps(),
    );
    expect(r.ok).toBe(true);
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ id: 5, slug: 'alpha', pipelineEnabled: true }),
      expect.objectContaining({ actor: expect.anything() }),
      { scope: 'pipeline:write' },
      { readMembership: undefined },
    );
    expect(insertDeal).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceId: 5,
        ownerId: 7,
        title: 'Wind farm',
        pipelineSwimlane: 'Sales',
        pipelineStatus: 'Identified',
      }),
    );
    expect(take).toHaveBeenCalledWith('pipeline.create:test-channel:7');
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      dealId: 42,
      title: 'Wind farm',
      track: 'Sales',
      stage: 'Identified',
    });
    expect(JSON.stringify(r.data)).not.toMatch(/chatRoomId/);
  });

  it('a refusal of the write rule is returned as is, and spends no rate budget', async () => {
    decide.mockResolvedValue({ ok: false, code: 'forbidden', message: 'x' });
    expect(
      await createDeal(
        {
          spaceSlug: 'alpha',
          title: 'Wind farm',
          track: 'Sales',
          stage: 'Identified',
        },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(take).not.toHaveBeenCalled();
    expect(insertDeal).not.toHaveBeenCalled();
  });

  it('saves GB and EU country codes', async () => {
    insertDeal.mockResolvedValueOnce(deal({ country: 'GB' }));
    const gb = await createDeal(
      {
        spaceSlug: 'alpha',
        title: 'UK card',
        track: 'Sales',
        stage: 'Identified',
        country: 'gb',
      },
      ctx(),
      deps(),
    );
    expect(gb.ok).toBe(true);
    expect(insertDeal).toHaveBeenCalledWith(
      expect.objectContaining({ country: 'GB' }),
    );

    insertDeal.mockResolvedValueOnce(deal({ country: 'EU' }));
    const eu = await createDeal(
      {
        spaceSlug: 'alpha',
        title: 'REScoop.eu',
        track: 'Partners',
        stage: 'Identified',
        country: 'EU',
      },
      ctx(),
      deps(),
    );
    expect(eu.ok).toBe(true);
    expect(insertDeal).toHaveBeenCalledWith(
      expect.objectContaining({ country: 'EU' }),
    );
  });

  it('an unknown track is invalid input before the store', async () => {
    expect(
      await createDeal(
        {
          spaceSlug: 'alpha',
          title: 'Wind farm',
          track: 'NotATrack',
          stage: 'Identified',
        },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'track' });
    expect(insertDeal).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('Pipeline off is not found, and spends no budget', async () => {
    findSpace.mockResolvedValue({
      id: 5,
      slug: 'alpha',
      web3SpaceId: 50,
      pipelineEnabled: false,
    });
    expect(
      await createDeal(
        {
          spaceSlug: 'alpha',
          title: 'Wind farm',
          track: 'Sales',
          stage: 'Identified',
        },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(insertDeal).not.toHaveBeenCalled();
  });
});

describe('updateDeal', () => {
  it('moves a deal between stages and lists the changed fields', async () => {
    const r = await patchDeal(
      { spaceSlug: 'alpha', dealId: 42, stage: 'Qualified' },
      ctx(),
      deps(),
    );
    expect(r.ok).toBe(true);
    expect(take).toHaveBeenCalledWith('pipeline.edit:test-channel:7');
    expect(updateDeal).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 42,
        spaceId: 5,
        pipelineStatus: 'Qualified',
      }),
    );
    if (!r.ok) return;
    expect(r.data.fields).toEqual(['stage']);
  });

  it('an empty patch is invalid input before the store', async () => {
    expect(
      await patchDeal({ spaceSlug: 'alpha', dealId: 42 }, ctx(), deps()),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'empty' });
    expect(updateDeal).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('a missing deal is not found, and spends no budget', async () => {
    findDeal.mockResolvedValue(null);
    expect(
      await patchDeal(
        { spaceSlug: 'alpha', dealId: 99, title: 'Gone' },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(take).not.toHaveBeenCalled();
  });
});

describe('deleteDeal', () => {
  it('deletes the row and spends the edit budget', async () => {
    const r = await deleteDeal(
      { spaceSlug: 'alpha', dealId: 42 },
      ctx(),
      deps(),
    );
    expect(r.ok).toBe(true);
    expect(take).toHaveBeenCalledWith('pipeline.edit:test-channel:7');
    expect(removeDeal).toHaveBeenCalledWith({ id: 42, spaceId: 5 });
    if (!r.ok) return;
    expect(r.data).toEqual({
      spaceId: 5,
      dealId: 42,
      spaceSlug: 'alpha',
    });
  });
});
