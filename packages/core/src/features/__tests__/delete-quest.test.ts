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
const deleteRecord = vi.fn();
vi.mock('../../data-access/quests', () => ({
  readQuestsListing: (_r: unknown, ...a: unknown[]) => listing(...a),
  deleteSpaceQuestRecord: (...a: unknown[]) => deleteRecord(...a),
}));

import { deleteQuest } from '../delete-quest';
import { mcpClientOrigin } from '../../origin';

const CLIENT = 'https://client.example/meta.json';
const ORIGIN = mcpClientOrigin({ clientId: CLIENT, clientName: 'Example AI' });
const caller = {
  kind: 'user',
  person: { id: 7, name: 'Ada', surname: 'Lovelace' },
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
const input = { spaceSlug: 'alpha', questSlug: 'clean-water' };
const run = (i: unknown = input) =>
  deleteQuest(i as never, ctx as never, deps());

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  listing.mockResolvedValue({
    items: [{ id: 77, slug: 'clean-water', status: 'active' }],
    total: 1,
  });
  deleteRecord.mockResolvedValue({ ok: true });
});

describe('deleteQuest', () => {
  it('deletes through the app function as the person', async () => {
    expect(await run()).toMatchObject({
      ok: true,
      data: {
        spaceId: 5,
        questId: 77,
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
      },
    });
    expect(deleteRecord).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        actor: { id: 7, name: 'Ada Lovelace' },
      }),
    );
    expect(take).toHaveBeenCalledWith('quests.edit:7');
  });

  it('maps a lead-only refusal', async () => {
    deleteRecord.mockResolvedValue({ ok: false, error: 'lead_only' });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'forbidden',
      field: 'lead',
    });
  });

  it('maps a ratified quest as conflict', async () => {
    deleteRecord.mockResolvedValue({
      ok: false,
      error: 'delete_blocked_ratified',
    });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'conflict',
      field: 'ratified',
    });
  });

  it('not found when the quest is missing', async () => {
    listing.mockResolvedValue({ items: [], total: 0 });
    expect(await run()).toMatchObject({ ok: false, code: 'not_found' });
    expect(deleteRecord).not.toHaveBeenCalled();
  });

  it('a space write refusal spends nothing', async () => {
    decide.mockResolvedValue({ ok: false, code: 'forbidden' });
    expect(await run()).toMatchObject({ ok: false, code: 'forbidden' });
    expect(take).not.toHaveBeenCalled();
    expect(deleteRecord).not.toHaveBeenCalled();
  });
});
