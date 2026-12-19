import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const listing = vi.fn();
const updateRecord = vi.fn();
vi.mock('../../data-access/quests', () => ({
  readQuestsListing: (_r: unknown, ...a: unknown[]) => listing(...a),
  updateSpaceQuestRecord: (...a: unknown[]) => updateRecord(...a),
}));
const resolveHandles = vi.fn();
vi.mock('../mention-people', () => ({
  resolveHandlesToPeople: (...a: unknown[]) => resolveHandles(...a),
}));

import { updateQuest } from '../update-quest';
import { mcpClientOrigin } from '../../origin';

const CLIENT = 'https://client.example/meta.json';
const ORIGIN = mcpClientOrigin({ clientId: CLIENT, clientName: 'Example AI' });
const caller = {
  kind: 'user',
  person: { id: 7, name: 'Ada', surname: 'Lovelace', avatarUrl: 'a.png' },
  address: '0x1',
  via: {
    clientId: CLIENT,
    scopes: ['spaces:read', 'quests:write'],
    spaceGrants: null,
    clientName: 'Example AI',
  },
};
const ctx = { actor: caller, origin: ORIGIN };
const take = vi.fn();
const deps = () => ({ rateLimiter: { take } });
const run = (i: unknown) => updateQuest(i as never, ctx as never, deps());

const quest = (over: Record<string, unknown> = {}) => ({
  id: 77,
  slug: 'clean-water',
  status: 'active',
  leadPersonId: 7,
  members: [{ personId: 7 }],
  milestones: [
    {
      id: 9,
      order: 1,
      name: 'Survey',
      description: '',
      dueDate: null,
      ownerPersonId: null,
      ownerName: null,
      status: 'done',
    },
    {
      id: 10,
      order: 2,
      name: 'Dig',
      description: 'Wells',
      dueDate: '2027-01-15',
      ownerPersonId: 7,
      ownerName: 'Ada Lovelace',
      status: 'in_progress',
    },
  ],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  listing.mockResolvedValue({ items: [quest()], total: 1 });
  updateRecord.mockResolvedValue({
    ok: true,
    quest: {
      id: 77,
      slug: 'clean-water',
      status: 'active',
      updatedAt: '2026-12-11T12:00:00.000Z',
    },
  });
});

describe('updateQuest', () => {
  it('patches title through the app function as the person', async () => {
    const r = await run({
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      title: 'Clean water',
    });
    expect(r).toMatchObject({
      ok: true,
      data: {
        spaceId: 5,
        questId: 77,
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        status: 'active',
        changed: ['title'],
      },
    });
    expect(updateRecord).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        patch: { name: 'Clean water' },
        actor: { id: 7, name: 'Ada Lovelace', avatarUrl: 'a.png' },
      }),
    );
    expect(take).toHaveBeenCalledWith('quests.edit:7');
  });

  it('maps milestone order to id, reorders, adds, and changes status', async () => {
    const r = await run({
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      milestones: [
        { order: 2, name: 'Dig wells', status: 'done' },
        { name: 'Pump', status: 'not_started' },
      ],
    });
    expect(r).toMatchObject({ ok: true, data: { changed: ['milestones'] } });
    const patch = updateRecord.mock.calls[0]![1].patch;
    expect(patch.milestones).toEqual([
      expect.objectContaining({
        id: 10,
        name: 'Dig wells',
        status: 'done',
        description: 'Wells',
      }),
      expect.objectContaining({
        name: 'Pump',
        status: 'not_started',
      }),
    ]);
    expect(patch.milestones[1].id).toBeUndefined();
  });

  it('a milestone order must be one of the quest', async () => {
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        milestones: [{ order: 9, name: 'Ghost' }],
      }),
    ).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'milestone',
    });
    expect(updateRecord).not.toHaveBeenCalled();
  });

  it('resolves the lead handle', async () => {
    resolveHandles.mockResolvedValue({
      ok: true,
      people: [{ id: 8, slug: 'bob', name: 'Bob', surname: 'Wells' }],
    });
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        lead: 'bob',
      }),
    ).toMatchObject({ ok: true, data: { changed: ['lead'] } });
    expect(updateRecord.mock.calls[0]![1].patch).toEqual({
      leadPersonId: 8,
      leadName: 'Bob Wells',
    });
  });

  it('resolves member handles and replaces the list', async () => {
    resolveHandles.mockResolvedValue({
      ok: true,
      people: [{ id: 8, slug: 'bob', name: 'Bob', surname: 'Wells' }],
    });
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        members: [{ handle: 'bob', roleLabel: 'Engineer' }],
      }),
    ).toMatchObject({ ok: true, data: { changed: ['members'] } });
    expect(updateRecord.mock.calls[0]![1].patch.members).toEqual([
      {
        personId: 8,
        memberName: 'Bob Wells',
        roleLabel: 'Engineer',
        responsibilities: [],
      },
    ]);
  });

  it('maps a lead-only mutation refusal', async () => {
    updateRecord.mockResolvedValue({ ok: false, error: 'lead_only' });
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        status: 'paused',
      }),
    ).toMatchObject({ ok: false, code: 'forbidden', field: 'lead' });
  });

  it('maps proposed as not_active', async () => {
    updateRecord.mockResolvedValue({ ok: false, error: 'not_active' });
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        title: 'Wait',
      }),
    ).toMatchObject({ ok: false, code: 'not_active' });
  });

  it('patches the settings flags as a single changed field', async () => {
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        stewardHealthSummaries: false,
        memberUpdateAlerts: false,
        deliverablesEnabled: true,
      }),
    ).toMatchObject({ ok: true, data: { changed: ['settings'] } });
    expect(updateRecord.mock.calls[0]![1].patch).toEqual({
      stewardHealthSummaries: false,
      memberUpdateAlerts: false,
      deliverablesEnabled: true,
    });
  });

  it('refuses deliverablesEnabled false when the same change adds deliverables', async () => {
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        deliverablesEnabled: false,
        deliverables: [{ name: 'Map', url: 'https://example.org/map' }],
      }),
    ).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'deliverablesEnabled',
    });
    expect(updateRecord).not.toHaveBeenCalled();
  });

  it('allows deliverablesEnabled false with an empty deliverables list', async () => {
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        deliverablesEnabled: false,
        deliverables: [],
      }),
    ).toMatchObject({
      ok: true,
      data: { changed: ['deliverables', 'settings'] },
    });
  });

  it('refuses an empty patch', async () => {
    expect(
      await run({ spaceSlug: 'alpha', questSlug: 'clean-water' }),
    ).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'empty',
    });
    expect(updateRecord).not.toHaveBeenCalled();
  });

  it('not found when the quest is missing', async () => {
    listing.mockResolvedValue({ items: [], total: 0 });
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'missing',
        title: 'X',
      }),
    ).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('rate limited per person', async () => {
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 4 });
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        title: 'X',
      }),
    ).toMatchObject({
      ok: false,
      code: 'rate_limited',
      retryAfterSeconds: 4,
    });
    expect(updateRecord).not.toHaveBeenCalled();
  });
});
