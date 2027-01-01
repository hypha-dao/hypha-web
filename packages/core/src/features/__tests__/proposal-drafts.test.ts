import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

/** Spaces by slug. Space 3 is on chain; space 4 too. */
const SPACES: Record<
  string,
  { id: number; slug: string; web3SpaceId: number }
> = {
  sandbox: { id: 3, slug: 'sandbox', web3SpaceId: 30 },
  'vault-test': { id: 4, slug: 'vault-test', web3SpaceId: 40 },
};
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: async (
    _request: unknown,
    { slug }: { slug: string },
  ) => SPACES[slug] ?? null,
}));

// The read rule is not under test here; scope, grant and membership are (the real write rule).
const decideRead = vi.fn();
vi.mock('../../access/policy', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../access/policy')>()),
  decideSpaceAccess: (...a: unknown[]) => decideRead(...a),
}));

/** The drafts table, in memory. Every operation is by author, as the real store is. */
type Row = {
  id: number;
  spaceId: number;
  authorPersonId: number;
  proposalType: string;
  title: string;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};
let rows: Row[] = [];
let nextId = 1;
let clock = 0;
const tick = () => new Date(Date.UTC(2026, 11, 1, 0, 0, clock++)).toISOString();
const spaceOf = (id: number) =>
  Object.values(SPACES).find((space) => space.id === id)!;
const asRecord = (row: Row) => ({
  id: row.id,
  spaceId: row.spaceId,
  spaceSlug: spaceOf(row.spaceId).slug,
  spaceTitle: spaceOf(row.spaceId).slug.toUpperCase(),
  proposalType: row.proposalType,
  title: row.title,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  payload: row.payload,
});
const writes = { created: 0, merged: 0, removed: 0 };

vi.mock('../../data-access/proposal-drafts', () => ({
  findOwnProposalDraft: async (
    _ctx: unknown,
    { draftId, authorPersonId }: { draftId: number; authorPersonId: number },
  ) => {
    const row = rows.find(
      (r) => r.id === draftId && r.authorPersonId === authorPersonId,
    );
    return row ? asRecord(row) : null;
  },
  findOwnProposalDrafts: async (
    _ctx: unknown,
    filter: { authorPersonId: number; spaceId?: number; proposalType?: string },
  ) =>
    rows
      .filter(
        (r) =>
          r.authorPersonId === filter.authorPersonId &&
          (filter.spaceId === undefined || r.spaceId === filter.spaceId) &&
          (!filter.proposalType || r.proposalType === filter.proposalType),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((row) => {
        const item: Partial<ReturnType<typeof asRecord>> = asRecord(row);
        delete item.payload;
        return item;
      }),
  createProposalDraftUnlessDuplicate: async (
    _ctx: unknown,
    draft: Omit<Row, 'id' | 'createdAt' | 'updatedAt'>,
    rule: { maxDrafts: number },
  ) => {
    const own = rows.filter(
      (r) =>
        r.spaceId === draft.spaceId &&
        r.authorPersonId === draft.authorPersonId,
    );
    const same = own.find(
      (r) =>
        r.proposalType === draft.proposalType &&
        JSON.stringify(r.payload) === JSON.stringify(draft.payload),
    );
    if (same) return { kind: 'duplicate', id: same.id };
    if (own.length >= rule.maxDrafts) return { kind: 'limit' };
    const now = tick();
    const row = { ...draft, id: nextId++, createdAt: now, updatedAt: now };
    rows.push(row);
    writes.created += 1;
    return { kind: 'created', id: row.id };
  },
  mergeOwnProposalDraftFields: async (
    _ctx: unknown,
    args: {
      draftId: number;
      authorPersonId: number;
      fields: Record<string, unknown>;
      cleared: string[];
      expectedUpdatedAt?: string;
    },
  ) => {
    const row = rows.find(
      (r) => r.id === args.draftId && r.authorPersonId === args.authorPersonId,
    );
    if (!row) return { ok: false, error: 'not_found' };
    if (args.expectedUpdatedAt && args.expectedUpdatedAt !== row.updatedAt) {
      return { ok: false, error: 'conflict' };
    }
    const payload = { ...row.payload };
    for (const name of args.cleared) delete payload[name];
    // PROPOSAL_DRAFT_STORED_MAX_BYTES, as the store's statement enforces it.
    if (JSON.stringify({ ...payload, ...args.fields }).length > 400_000) {
      return { ok: false, error: 'too_large' };
    }
    row.payload = { ...payload, ...args.fields };
    if (typeof args.fields.title === 'string') row.title = args.fields.title;
    row.updatedAt = tick();
    writes.merged += 1;
    return { ok: true, draft: asRecord(row) };
  },
  removeOwnProposalDraft: async (
    _ctx: unknown,
    { draftId, authorPersonId }: { draftId: number; authorPersonId: number },
  ) => {
    const before = rows.length;
    rows = rows.filter(
      (r) => !(r.id === draftId && r.authorPersonId === authorPersonId),
    );
    if (rows.length < before) writes.removed += 1;
    return rows.length < before;
  },
}));

import {
  PROPOSALS_WRITE_SCOPE,
  PROPOSAL_DRAFTS_PER_SPACE_MAX,
  createProposalDraft,
  deleteProposalDraft,
  getProposalDraft,
  listProposalDraftTypes,
  listProposalDrafts,
  updateProposalDraft,
} from '../proposal-drafts';
import { mcpClientOrigin } from '../../origin';
import { PROPOSAL_DRAFT_TYPE_KEYS } from '../../proposal-drafts/types';
import { PROPOSAL_DRAFT_LIMITS, proposalDraftRateKey } from '../write-guards';

const CLIENT = 'https://client.example/meta.json';
const ORIGIN = mcpClientOrigin({ clientId: CLIENT, clientName: 'Example AI' });

function callerFor(
  personId: number,
  over: { scopes?: string[]; spaceGrants?: number[] | null } = {},
) {
  return {
    kind: 'user' as const,
    person: { id: personId, name: 'Ada', surname: 'Lovelace' },
    address: '0x1' as const,
    via: {
      clientId: CLIENT,
      scopes: over.scopes ?? ['spaces:read', PROPOSALS_WRITE_SCOPE],
      spaceGrants: over.spaceGrants === undefined ? null : over.spaceGrants,
      clientName: 'Example AI',
    },
  };
}
const ADA = 7;
const BOB = 8;
const readCtx = (caller = callerFor(ADA)) =>
  ({ actor: caller, channelId: 'test-channel' } as never);
const writeCtx = (caller = callerFor(ADA)) =>
  ({ actor: caller, channelId: 'test-channel', origin: ORIGIN } as never);

const take = vi.fn();
const readMembership = vi.fn();
const deps = () => ({ rateLimiter: { take }, readMembership });

function seed(over: Partial<Row> = {}): Row {
  const now = tick();
  const row: Row = {
    id: nextId++,
    spaceId: 3,
    authorPersonId: ADA,
    proposalType: 'deploy-funds',
    title: 'Fund the garden',
    payload: { title: 'Fund the garden', description: 'Soil and seeds' },
    createdAt: now,
    updatedAt: now,
    ...over,
  };
  rows.push(row);
  return row;
}

beforeEach(() => {
  vi.clearAllMocks();
  rows = [];
  nextId = 1;
  clock = 0;
  writes.created = 0;
  writes.merged = 0;
  writes.removed = 0;
  decideRead.mockResolvedValue({ outcome: 'full' });
  readMembership.mockResolvedValue({ isMember: true, isDelegate: false });
  take.mockResolvedValue({ ok: true });
});

describe('the scope and the budget', () => {
  it('has its own write scope and one shared budget per person', () => {
    expect(PROPOSALS_WRITE_SCOPE).toBe('proposals:write');
    expect(PROPOSAL_DRAFT_LIMITS).toEqual([
      { limit: 10, windowMs: 60_000 },
      { limit: 60, windowMs: 3_600_000 },
    ]);
    expect(proposalDraftRateKey('ch', 7)).toBe('proposals.draft:ch:7');
  });
});

describe('listProposalDraftTypes', () => {
  it('lists every proposal type with its fields', async () => {
    const r = await listProposalDraftTypes({}, readCtx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((item) => item.key)).toEqual([
      ...PROPOSAL_DRAFT_TYPE_KEYS,
    ]);
    for (const item of r.data.items) {
      expect(item.label).not.toBe('');
      expect(item.description).not.toBe('');
      expect(item.fields.map((field) => field.name)).toEqual(
        expect.arrayContaining(['title', 'description']),
      );
    }
  });

  it('returns one type when asked, and refuses a type that does not exist', async () => {
    const one = await listProposalDraftTypes(
      { proposalType: 'airdrop' },
      readCtx(),
    );
    expect(one.ok && one.data.items.map((item) => item.key)).toEqual([
      'airdrop',
    ]);
    const none = await listProposalDraftTypes(
      { proposalType: 'takeover' },
      readCtx(),
    );
    expect(none).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'proposalType',
    });
  });

  it('needs a signed-in user', async () => {
    const r = await listProposalDraftTypes({}, {
      actor: { kind: 'guest' },
      channelId: 'test-channel',
    } as never);
    expect(r).toMatchObject({ ok: false, code: 'unauthenticated' });
  });
});

describe('createProposalDraft', () => {
  const input = {
    spaceSlug: 'sandbox',
    proposalType: 'deploy-funds',
    fields: { title: 'Fund the garden', description: 'Soil and seeds' },
  };

  it('stores the draft for the caller and reports what the form still asks for', async () => {
    const r = await createProposalDraft(input, writeCtx(), deps());
    expect(r).toMatchObject({
      ok: true,
      data: {
        id: 1,
        spaceId: 3,
        spaceSlug: 'sandbox',
        proposalType: 'deploy-funds',
        duplicate: false,
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      authorPersonId: ADA,
      spaceId: 3,
      proposalType: 'deploy-funds',
      title: 'Fund the garden',
      payload: { title: 'Fund the garden', description: 'Soil and seeds' },
    });
    expect(take).toHaveBeenCalledWith('proposals.draft:test-channel:7');
    if (r.ok) expect(Array.isArray(r.data.openIssues)).toBe(true);
  });

  it('a partial draft is fine: the missing fields come back as open issues', async () => {
    const r = await createProposalDraft(
      { ...input, fields: { title: 'Only a title' } },
      writeCtx(),
      deps(),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.openIssues.map((issue) => issue.path)).toContain(
        'description',
      );
    }
  });

  it('the same fields again return the first draft and write nothing', async () => {
    await createProposalDraft(input, writeCtx(), deps());
    const again = await createProposalDraft(input, writeCtx(), deps());
    expect(again).toMatchObject({ ok: true, data: { id: 1, duplicate: true } });
    expect(rows).toHaveLength(1);
    expect(writes.created).toBe(1);
  });

  it('refuses a token without the proposal drafts scope, whatever else it may write', async () => {
    const caller = callerFor(ADA, {
      scopes: ['spaces:read', 'quests:write', 'signals:write'],
    });
    const r = await createProposalDraft(input, writeCtx(caller), deps());
    expect(r).toMatchObject({ ok: false, code: 'forbidden' });
    expect(rows).toHaveLength(0);
    expect(take).not.toHaveBeenCalled();
  });

  it('refuses a caller that is not an AI client acting for a person', async () => {
    const noClient = { ...callerFor(ADA), via: undefined };
    const r = await createProposalDraft(
      input,
      { actor: noClient, channelId: 'test-channel', origin: ORIGIN } as never,
      deps(),
    );
    expect(r).toMatchObject({ ok: false, code: 'unauthenticated' });
    const guest = await createProposalDraft(
      input,
      {
        actor: { kind: 'guest' },
        channelId: 'test-channel',
        origin: ORIGIN,
      } as never,
      deps(),
    );
    expect(guest).toMatchObject({ ok: false, code: 'unauthenticated' });
    expect(rows).toHaveLength(0);
  });

  it('refuses an origin that is not the token’s own client', async () => {
    const other = mcpClientOrigin({
      clientId: 'https://other.example/meta.json',
      clientName: 'Other',
    });
    const r = await createProposalDraft(
      input,
      {
        actor: callerFor(ADA),
        channelId: 'test-channel',
        origin: other,
      } as never,
      deps(),
    );
    expect(r).toMatchObject({ ok: false, code: 'forbidden' });
    expect(rows).toHaveLength(0);
  });

  it('a space the person did not choose for this client is not found', async () => {
    const caller = callerFor(ADA, { spaceGrants: [4] });
    const r = await createProposalDraft(input, writeCtx(caller), deps());
    expect(r).toMatchObject({ ok: false, code: 'not_found' });
    expect(rows).toHaveLength(0);
  });

  it('refuses someone who is neither a member nor a delegate of the space', async () => {
    readMembership.mockResolvedValue({ isMember: false, isDelegate: false });
    const r = await createProposalDraft(input, writeCtx(), deps());
    expect(r).toMatchObject({ ok: false, code: 'forbidden' });
    expect(rows).toHaveLength(0);
  });

  it('an unknown space and an unknown type are refused', async () => {
    expect(
      await createProposalDraft(
        { ...input, spaceSlug: 'nowhere' },
        writeCtx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(
      await createProposalDraft(
        { ...input, proposalType: 'takeover' },
        writeCtx(),
        deps(),
      ),
    ).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'proposalType',
    });
    expect(rows).toHaveLength(0);
  });

  it('refuses invalid fields with every problem listed, before any budget is spent', async () => {
    const r = await createProposalDraft(
      {
        ...input,
        fields: { title: 'x'.repeat(60), recipient: 'ada', bogus: 1 },
      },
      writeCtx(),
      deps(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('invalid_input');
      expect(
        (r as { issues?: { path: string }[] }).issues
          ?.map((i) => i.path)
          .sort(),
      ).toEqual(['bogus', 'recipient', 'title']);
    }
    expect(take).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });

  it('refuses the fields the server sets: a client cannot name another space or author', async () => {
    const r = await createProposalDraft(
      { ...input, fields: { title: 'T', spaceId: 4, creatorId: BOB } },
      writeCtx(),
      deps(),
    );
    expect(r).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(rows).toHaveLength(0);
  });

  it('refuses extra top-level input, such as an author', async () => {
    const r = await createProposalDraft(
      { ...input, authorPersonId: BOB } as never,
      writeCtx(),
      deps(),
    );
    expect(r).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(rows).toHaveLength(0);
  });

  it('stops at the rate limit and at the cap of drafts per space', async () => {
    take.mockResolvedValueOnce({ ok: false, retryAfterSeconds: 30 });
    expect(await createProposalDraft(input, writeCtx(), deps())).toMatchObject({
      ok: false,
      code: 'rate_limited',
      retryAfterSeconds: 30,
    });
    expect(rows).toHaveLength(0);

    for (let i = 0; i < PROPOSAL_DRAFTS_PER_SPACE_MAX; i += 1) {
      seed({ payload: { title: `Draft ${i}` } });
    }
    expect(await createProposalDraft(input, writeCtx(), deps())).toMatchObject({
      ok: false,
      code: 'limit_reached',
    });
    expect(rows).toHaveLength(PROPOSAL_DRAFTS_PER_SPACE_MAX);
  });
});

describe('listProposalDrafts and getProposalDraft: only the caller’s own', () => {
  it('lists the caller’s drafts and never anyone else’s', async () => {
    seed({ title: 'Mine' });
    seed({ authorPersonId: BOB, title: 'Bob’s' });
    seed({ spaceId: 4, proposalType: 'airdrop', title: 'Mine elsewhere' });
    const r = await listProposalDrafts({}, readCtx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((item) => item.title).sort()).toEqual([
      'Mine',
      'Mine elsewhere',
    ]);
    expect(r.data.items[0]).toHaveProperty('proposalTypeLabel');
    expect(r.data.items[0]).not.toHaveProperty('payload');
    expect(r.data.items[0]).not.toHaveProperty('fields');

    const bob = await listProposalDrafts({}, readCtx(callerFor(BOB)));
    expect(bob.ok && bob.data.items.map((item) => item.title)).toEqual([
      'Bob’s',
    ]);
  });

  it('filters by space and by type', async () => {
    seed({ title: 'Funding here' });
    seed({ proposalType: 'airdrop', title: 'Airdrop here' });
    seed({ spaceId: 4, title: 'Funding there' });
    const bySpace = await listProposalDrafts(
      { spaceSlug: 'vault-test' },
      readCtx(),
    );
    expect(bySpace.ok && bySpace.data.items.map((i) => i.title)).toEqual([
      'Funding there',
    ]);
    const byType = await listProposalDrafts(
      { proposalType: 'airdrop' },
      readCtx(),
    );
    expect(byType.ok && byType.data.items.map((i) => i.title)).toEqual([
      'Airdrop here',
    ]);
    const both = await listProposalDrafts(
      { spaceSlug: 'sandbox', proposalType: 'deploy-funds' },
      readCtx(),
    );
    expect(both.ok && both.data.items.map((i) => i.title)).toEqual([
      'Funding here',
    ]);
  });

  it('leaves out drafts in spaces the person did not choose for this client', async () => {
    seed({ title: 'Chosen' });
    seed({ spaceId: 4, title: 'Not chosen' });
    const caller = callerFor(ADA, { spaceGrants: [3] });
    const r = await listProposalDrafts({}, readCtx(caller));
    expect(r.ok && r.data.items.map((i) => i.title)).toEqual(['Chosen']);
  });

  it('a space the caller may not see, an unknown space and an unknown type are refused', async () => {
    decideRead.mockResolvedValueOnce({
      outcome: 'none',
      failure: { ok: false, code: 'forbidden' },
    });
    expect(
      await listProposalDrafts({ spaceSlug: 'sandbox' }, readCtx()),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(
      await listProposalDrafts({ spaceSlug: 'nowhere' }, readCtx()),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(
      await listProposalDrafts({ proposalType: 'takeover' }, readCtx()),
    ).toMatchObject({ ok: false, code: 'invalid_input' });
  });

  it('gets the caller’s own draft with its fields', async () => {
    const row = seed();
    const r = await getProposalDraft({ draftId: row.id }, readCtx());
    expect(r).toMatchObject({
      ok: true,
      data: {
        id: row.id,
        spaceSlug: 'sandbox',
        proposalType: 'deploy-funds',
        proposalTypeLabel: 'Funding',
        fields: { title: 'Fund the garden', description: 'Soil and seeds' },
      },
    });
  });

  it("someone else's draft is not found, exactly as an id that does not exist", async () => {
    const theirs = seed({ authorPersonId: BOB });
    const asAda = await getProposalDraft({ draftId: theirs.id }, readCtx());
    const missing = await getProposalDraft({ draftId: 999 }, readCtx());
    expect(asAda).toEqual(missing);
    expect(asAda).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('a draft in a space the person did not choose for this client is not found', async () => {
    const row = seed({ spaceId: 4 });
    const caller = callerFor(ADA, { spaceGrants: [3] });
    expect(
      await getProposalDraft({ draftId: row.id }, readCtx(caller)),
    ).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('guests get nothing', async () => {
    const guest = { actor: { kind: 'guest' }, channelId: 'c' } as never;
    expect(await listProposalDrafts({}, guest)).toMatchObject({
      ok: false,
      code: 'unauthenticated',
    });
    expect(await getProposalDraft({ draftId: 1 }, guest)).toMatchObject({
      ok: false,
      code: 'unauthenticated',
    });
  });
});

describe('updateProposalDraft', () => {
  it('sets the given fields, clears the ones given as null, and keeps the rest', async () => {
    const row = seed({
      payload: {
        title: 'Fund the garden',
        description: 'Soil and seeds',
        videoUrl: 'https://example.org/v',
      },
    });
    const r = await updateProposalDraft(
      {
        draftId: row.id,
        fields: { title: 'Fund the orchard', videoUrl: null },
      },
      writeCtx(),
      deps(),
    );
    expect(r).toMatchObject({
      ok: true,
      data: {
        id: row.id,
        spaceSlug: 'sandbox',
        proposalType: 'deploy-funds',
        changed: ['title', 'videoUrl'],
      },
    });
    expect(rows[0]!.payload).toEqual({
      title: 'Fund the orchard',
      description: 'Soil and seeds',
    });
    expect(rows[0]!.title).toBe('Fund the orchard');
    // Still the same single draft, of the same author, space and type.
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      authorPersonId: ADA,
      spaceId: 3,
      proposalType: 'deploy-funds',
    });
  });

  it("someone else's draft is not found and is not changed", async () => {
    const theirs = seed({ authorPersonId: BOB });
    const before = JSON.stringify(rows);
    const r = await updateProposalDraft(
      { draftId: theirs.id, fields: { title: 'Mine now' } },
      writeCtx(),
      deps(),
    );
    expect(r).toMatchObject({ ok: false, code: 'not_found' });
    expect(JSON.stringify(rows)).toBe(before);
    expect(take).not.toHaveBeenCalled();
  });

  it('validates against the draft’s own type', async () => {
    const row = seed({ proposalType: 'change-voting-method', payload: {} });
    const bad = await updateProposalDraft(
      { draftId: row.id, fields: { votingMethod: 'nope' } },
      writeCtx(),
      deps(),
    );
    expect(bad).toMatchObject({ ok: false, code: 'invalid_input' });
    // A field of another type is not a field of this one.
    const foreign = await updateProposalDraft(
      { draftId: row.id, fields: { airdrop: {} } },
      writeCtx(),
      deps(),
    );
    expect(foreign).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(writes.merged).toBe(0);
  });

  it('refuses an empty change, and a change of type or space', async () => {
    const row = seed();
    expect(
      await updateProposalDraft(
        { draftId: row.id, fields: {} },
        writeCtx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'fields' });
    for (const extra of [
      { proposalType: 'airdrop' },
      { spaceSlug: 'vault-test' },
    ]) {
      expect(
        await updateProposalDraft(
          { draftId: row.id, fields: { title: 'T' }, ...extra } as never,
          writeCtx(),
          deps(),
        ),
      ).toMatchObject({ ok: false, code: 'invalid_input' });
    }
    expect(writes.merged).toBe(0);
  });

  it('does not write over a draft that changed since it was read', async () => {
    const row = seed();
    const r = await updateProposalDraft(
      {
        draftId: row.id,
        fields: { title: 'Late' },
        expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
      },
      writeCtx(),
      deps(),
    );
    expect(r).toMatchObject({ ok: false, code: 'conflict' });
    expect(rows[0]!.title).toBe('Fund the garden');
    const ok = await updateProposalDraft(
      {
        draftId: row.id,
        fields: { title: 'In time' },
        expectedUpdatedAt: row.updatedAt,
      },
      writeCtx(),
      deps(),
    );
    expect(ok.ok).toBe(true);
  });

  it('a change that fits by itself is refused when the draft would become too large', async () => {
    const row = seed();
    // What is already stored is close to the cap of a stored draft.
    rows[0]!.payload = {
      ...rows[0]!.payload,
      responsibilities: 'y'.repeat(399_990),
    };
    const r = await updateProposalDraft(
      { draftId: row.id, fields: { title: 'One more field' } },
      writeCtx(),
      deps(),
    );
    expect(r).toMatchObject({
      ok: false,
      code: 'invalid_input',
      issues: [{ path: '', message: 'The draft is too large.' }],
    });
    expect(rows[0]!.title).toBe('Fund the garden');
    expect(writes.merged).toBe(0);
  });

  it('needs the scope, and membership of the draft’s space', async () => {
    const row = seed();
    const noScope = callerFor(ADA, { scopes: ['spaces:read', 'quests:write'] });
    expect(
      await updateProposalDraft(
        { draftId: row.id, fields: { title: 'T' } },
        writeCtx(noScope),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    readMembership.mockResolvedValue({ isMember: false, isDelegate: false });
    expect(
      await updateProposalDraft(
        { draftId: row.id, fields: { title: 'T' } },
        writeCtx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(writes.merged).toBe(0);
  });

  it('a draft in a space not chosen for this client is not found', async () => {
    const row = seed({ spaceId: 4 });
    const caller = callerFor(ADA, { spaceGrants: [3] });
    expect(
      await updateProposalDraft(
        { draftId: row.id, fields: { title: 'T' } },
        writeCtx(caller),
        deps(),
      ),
    ).toMatchObject({
      ok: false,
      code: 'not_found',
      message: 'Draft not found',
    });
  });

  it('stops at the rate limit', async () => {
    const row = seed();
    take.mockResolvedValueOnce({ ok: false, retryAfterSeconds: 12 });
    expect(
      await updateProposalDraft(
        { draftId: row.id, fields: { title: 'T' } },
        writeCtx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'rate_limited', retryAfterSeconds: 12 });
    expect(writes.merged).toBe(0);
  });
});

describe('a core contributor draft: the compensation period and expected compensation are optional', () => {
  const RECIPIENT = '0x1111111111111111111111111111111111111111';
  const TOKEN = '0x2222222222222222222222222222222222222222';
  const role = {
    title: 'Treasurer role',
    description: 'Keeps the books.',
    recipient: RECIPIENT,
    roleTitle: 'Treasurer',
    durationValue: 6,
    durationUnit: 'months',
    timeCommitmentPercent: 50,
    responsibilities: [{ text: 'Keep the books' }],
  };
  const input = {
    spaceSlug: 'sandbox',
    proposalType: 'core-contributor',
    fields: role,
  };

  it('the type lists both as optional, and the role fields as required', async () => {
    const r = await listProposalDraftTypes(
      { proposalType: 'core-contributor' },
      readCtx(),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const required = Object.fromEntries(
      r.data.items[0]!.fields.map((field) => [field.name, field.required]),
    );
    expect(required.compensationPeriod).toBe(false);
    expect(required.payouts).toBe(false);
    expect(required.roleTitle).toBe(true);
    expect(required.timeCommitmentPercent).toBe(true);
    expect(required.responsibilities).toBe(true);
  });

  it('a draft with neither is stored and is one the form accepts as it is', async () => {
    const r = await createProposalDraft(input, writeCtx(), deps());
    expect(r).toMatchObject({
      ok: true,
      data: { proposalType: 'core-contributor', openIssues: [] },
    });
    expect(Object.keys(rows[0]!.payload).sort()).toEqual(
      Object.keys(role).sort(),
    );
  });

  it('each can be added, changed and cleared again with an update, independently', async () => {
    const created = await createProposalDraft(input, writeCtx(), deps());
    const draftId = created.ok ? created.data.id : -1;

    const withPeriod = await updateProposalDraft(
      { draftId, fields: { compensationPeriod: 'quarter' } },
      writeCtx(),
      deps(),
    );
    expect(withPeriod).toMatchObject({ ok: true, data: { openIssues: [] } });
    expect(rows[0]!.payload.compensationPeriod).toBe('quarter');
    expect(Object.keys(rows[0]!.payload)).not.toContain('payouts');

    const withPayouts = await updateProposalDraft(
      {
        draftId,
        fields: {
          compensationPeriod: null,
          payouts: [{ amount: '500', token: TOKEN }],
        },
      },
      writeCtx(),
      deps(),
    );
    expect(withPayouts).toMatchObject({ ok: true, data: { openIssues: [] } });
    expect(Object.keys(rows[0]!.payload)).not.toContain('compensationPeriod');
    expect(rows[0]!.payload.payouts).toEqual([{ amount: '500', token: TOKEN }]);

    const cleared = await updateProposalDraft(
      { draftId, fields: { payouts: null } },
      writeCtx(),
      deps(),
    );
    expect(cleared).toMatchObject({ ok: true, data: { openIssues: [] } });
    expect(Object.keys(rows[0]!.payload).sort()).toEqual(
      Object.keys(role).sort(),
    );
  });

  it('a value that is given is still checked', async () => {
    const r = await createProposalDraft(
      {
        ...input,
        fields: {
          ...role,
          compensationPeriod: 'fortnight',
          payouts: [{ amount: '0', token: TOKEN }],
        },
      },
      writeCtx(),
      deps(),
    );
    expect(r).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(rows).toHaveLength(0);
  });
});

describe('deleteProposalDraft', () => {
  it('removes the caller’s own draft', async () => {
    const row = seed();
    const r = await deleteProposalDraft(
      { draftId: row.id },
      writeCtx(),
      deps(),
    );
    expect(r).toEqual({
      ok: true,
      data: { draftId: row.id, spaceId: 3, spaceSlug: 'sandbox' },
    });
    expect(rows).toHaveLength(0);
  });

  it("someone else's draft is not found and stays", async () => {
    const theirs = seed({ authorPersonId: BOB });
    const r = await deleteProposalDraft(
      { draftId: theirs.id },
      writeCtx(),
      deps(),
    );
    expect(r).toMatchObject({ ok: false, code: 'not_found' });
    expect(rows).toHaveLength(1);
    expect(writes.removed).toBe(0);
  });

  it('needs the scope and a valid id', async () => {
    const row = seed();
    const noScope = callerFor(ADA, { scopes: ['spaces:read'] });
    expect(
      await deleteProposalDraft({ draftId: row.id }, writeCtx(noScope), deps()),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(
      await deleteProposalDraft({ draftId: -1 }, writeCtx(), deps()),
    ).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(rows).toHaveLength(1);
  });
});

describe('nothing here submits a proposal', () => {
  it('the feature module exports draft operations only', async () => {
    const module = await import('../proposal-drafts');
    const functions = Object.entries(module)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)
      .sort();
    expect(functions).toEqual([
      'createProposalDraft',
      'deleteProposalDraft',
      'getProposalDraft',
      'listProposalDraftTypes',
      'listProposalDrafts',
      'updateProposalDraft',
    ]);
  });

  it('the feature source reaches no chain, document or agreement code', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(
      new URL('../proposal-drafts/index.ts', import.meta.url),
      'utf8',
    );
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1]!);
    for (const path of imports) {
      expect(path).not.toMatch(
        /web3|governance|agreement|document|viem|wagmi/i,
      );
    }
  });
});
