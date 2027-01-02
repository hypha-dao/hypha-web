import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Draft = {
  id: number;
  spaceId: number;
  authorPersonId: number;
  proposalType: string;
  title: string;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

/**
 * The store stands in for the database. Like the real one, each function reads and writes only
 * the rows of the `authorPersonId` it is given: what these tests check is that the routes always
 * give it the person of the token, and nothing from the request.
 */
const state = vi.hoisted(() => ({
  drafts: [] as Draft[],
  nextId: 1,
  people: { 'token-alice': 1, 'token-bob': 2, 'token-carol': 3 } as Record<
    string,
    number
  >,
  spaces: { 'vault-test': 5, sandbox: 6 } as Record<string, number>,
  // Carol is signed in but is not a member of any space.
  members: { 'vault-test': [1, 2], sandbox: [1, 2] } as Record<
    string,
    number[]
  >,
  storeCalls: [] as { name: string; authorPersonId: number }[],
}));

vi.mock('@hypha-platform/core/server', () => {
  const TYPES = new Set(['deploy-funds', 'airdrop', 'collective-agreement']);
  const called = (name: string, authorPersonId: number) =>
    state.storeCalls.push({ name, authorPersonId });
  // What the store gives back: the draft without its author.
  const publicDraft = (draft: Draft) => {
    const rest: Partial<Draft> = { ...draft };
    delete rest.authorPersonId;
    return rest;
  };
  return {
    connectionFor: () => ({}),
    isProposalDraftTypeKey: (value: string) => TYPES.has(value),
    findSpaceShellBySlug: async ({ slug }: { slug: string }) =>
      slug in state.spaces ? { id: state.spaces[slug], slug } : null,
    resolvePersonFromAuthToken: async (token: string) =>
      token in state.people ? { id: state.people[token] } : null,
    authorizeSpacePanelInteraction: async ({
      spaceSlug,
      authToken,
    }: {
      spaceSlug: string;
      authToken: string;
    }) => {
      const id = state.people[authToken];
      return id && state.members[spaceSlug]?.includes(id)
        ? { authorized: true, person: { id } }
        : { authorized: false, message: 'Not a member of this space.' };
    },
    findProposalDrafts: async ({
      authorPersonId,
      spaceId,
      proposalType,
    }: {
      authorPersonId: number;
      spaceId?: number;
      proposalType?: string;
    }) => {
      called('findProposalDrafts', authorPersonId);
      return state.drafts
        .filter(
          (d) =>
            d.authorPersonId === authorPersonId &&
            (spaceId === undefined || d.spaceId === spaceId) &&
            (proposalType === undefined || d.proposalType === proposalType),
        )
        .map((draft) => {
          const item = publicDraft(draft);
          delete item.payload;
          return item;
        });
    },
    findProposalDraft: async ({
      draftId,
      authorPersonId,
    }: {
      draftId: number;
      authorPersonId: number;
    }) => {
      called('findProposalDraft', authorPersonId);
      const draft = state.drafts.find(
        (d) => d.id === draftId && d.authorPersonId === authorPersonId,
      );
      return draft ? publicDraft(draft) : null;
    },
    removeProposalDraft: async ({
      draftId,
      authorPersonId,
    }: {
      draftId: number;
      authorPersonId: number;
    }) => {
      called('removeProposalDraft', authorPersonId);
      const index = state.drafts.findIndex(
        (d) => d.id === draftId && d.authorPersonId === authorPersonId,
      );
      if (index === -1) return false;
      state.drafts.splice(index, 1);
      return true;
    },
    saveFormProposalDraft: async ({
      spaceId,
      authorPersonId,
      proposalType,
      draftId,
      payload,
      expectedUpdatedAt,
    }: {
      spaceId: number;
      authorPersonId: number;
      proposalType: string;
      draftId?: number;
      payload: unknown;
      expectedUpdatedAt?: string;
    }) => {
      called('saveFormProposalDraft', authorPersonId);
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return {
          ok: false,
          error: 'invalid_input',
          issues: [{ path: '', message: 'The draft must be an object.' }],
        };
      }
      const values = payload as Record<string, unknown>;
      const title = typeof values.title === 'string' ? values.title : '';
      if (draftId !== undefined) {
        const draft = state.drafts.find(
          (d) =>
            d.id === draftId &&
            d.authorPersonId === authorPersonId &&
            d.spaceId === spaceId &&
            d.proposalType === proposalType,
        );
        if (!draft) return { ok: false, error: 'not_found' };
        // Saved since the form last saw it: left as it is.
        if (
          expectedUpdatedAt !== undefined &&
          expectedUpdatedAt !== draft.updatedAt
        ) {
          return { ok: false, error: 'conflict', draft: publicDraft(draft) };
        }
        draft.payload = values;
        draft.title = title;
        draft.updatedAt = new Date(
          new Date(draft.updatedAt).getTime() + 1_000,
        ).toISOString();
        return { ok: true, draft: publicDraft(draft), created: false };
      }
      const draft: Draft = {
        id: state.nextId++,
        spaceId,
        authorPersonId,
        proposalType,
        title,
        payload: values,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      };
      state.drafts.push(draft);
      return { ok: true, draft: publicDraft(draft), created: true };
    },
  };
});

import { GET as listDrafts, POST as createDraft } from '../route';
import {
  DELETE as deleteDraft,
  GET as getDraft,
  PUT as updateDraft,
} from '../[draftId]/route';

function request(
  pathName: string,
  init: { method?: string; body?: unknown; token?: string | null } = {},
): NextRequest {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (init.token !== null) {
    headers.Authorization = `Bearer ${init.token ?? 'token-alice'}`;
  }
  return new NextRequest(`http://localhost${pathName}`, {
    method: init.method ?? 'GET',
    headers,
    body:
      init.body === undefined
        ? undefined
        : typeof init.body === 'string'
        ? init.body
        : JSON.stringify(init.body),
  });
}

const inSpace = (spaceSlug = 'vault-test') => ({
  params: Promise.resolve({ spaceSlug }),
});
const forDraft = (draftId: number | string, spaceSlug = 'vault-test') => ({
  params: Promise.resolve({ spaceSlug, draftId: String(draftId) }),
});

const BASE = '/api/v1/spaces/vault-test/proposal-drafts';

function seed(over: Partial<Draft> = {}): Draft {
  const draft: Draft = {
    id: state.nextId++,
    spaceId: 5,
    authorPersonId: 1,
    proposalType: 'deploy-funds',
    title: 'Fund the garden',
    payload: { title: 'Fund the garden', description: 'Soil' },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    ...over,
  };
  state.drafts.push(draft);
  return draft;
}

beforeEach(() => {
  state.drafts = [];
  state.nextId = 1;
  state.storeCalls = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('proposal drafts API: signing in', () => {
  it.each([
    ['list', () => listDrafts(request(BASE, { token: null }), inSpace())],
    [
      'create',
      () =>
        createDraft(
          request(BASE, {
            method: 'POST',
            token: null,
            body: { proposalType: 'deploy-funds', payload: {} },
          }),
          inSpace(),
        ),
    ],
    ['get', () => getDraft(request(`${BASE}/1`, { token: null }), forDraft(1))],
    [
      'update',
      () =>
        updateDraft(
          request(`${BASE}/1`, {
            method: 'PUT',
            token: null,
            body: { proposalType: 'deploy-funds', payload: {} },
          }),
          forDraft(1),
        ),
    ],
    [
      'delete',
      () =>
        deleteDraft(
          request(`${BASE}/1`, { method: 'DELETE', token: null }),
          forDraft(1),
        ),
    ],
  ])('%s answers 401 without a token and touches no draft', async (_, run) => {
    seed();
    const response = await run();
    expect(response.status).toBe(401);
    expect(state.storeCalls).toEqual([]);
    expect(state.drafts).toHaveLength(1);
  });

  it('answers 401 for a token that names nobody', async () => {
    seed();
    const response = await listDrafts(
      request(BASE, { token: 'token-nobody' }),
      inSpace(),
    );
    expect(response.status).toBe(401);
    expect(state.storeCalls).toEqual([]);
  });

  it('answers 404 for a space that does not exist', async () => {
    const response = await listDrafts(
      request('/api/v1/spaces/none/proposal-drafts'),
      inSpace('none'),
    );
    expect(response.status).toBe(404);
  });
});

describe('proposal drafts API: a draft is private to its creator', () => {
  it('list gives only the drafts of the person of the token, in this space', async () => {
    const mine = seed();
    seed({ authorPersonId: 2, title: 'Bob’s secret' });
    seed({ spaceId: 6, title: 'Mine, other space' });

    const response = await listDrafts(request(BASE), inSpace());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.drafts.map((d: Draft) => d.id)).toEqual([mine.id]);
    expect(JSON.stringify(body)).not.toContain('secret');
    // The list carries no form values.
    expect(body.drafts[0]).not.toHaveProperty('payload');
  });

  it('a person id in the request changes nothing: the token decides', async () => {
    seed({ authorPersonId: 2, title: 'Bob’s secret' });
    const response = await listDrafts(
      request(`${BASE}?authorPersonId=2&personId=2&author=2`),
      inSpace(),
    );
    const body = await response.json();
    expect(body.drafts).toEqual([]);
    expect(state.storeCalls).toEqual([
      { name: 'findProposalDrafts', authorPersonId: 1 },
    ]);
  });

  it('list filters by type, and an unknown type lists nothing', async () => {
    seed();
    const airdrop = seed({ proposalType: 'airdrop' });
    const filtered = await (
      await listDrafts(request(`${BASE}?type=airdrop`), inSpace())
    ).json();
    expect(filtered.drafts.map((d: Draft) => d.id)).toEqual([airdrop.id]);
    const unknown = await (
      await listDrafts(request(`${BASE}?type=takeover`), inSpace())
    ).json();
    expect(unknown.drafts).toEqual([]);
  });

  it("someone else's draft reads as not found, the same as one that does not exist", async () => {
    const bobs = seed({ authorPersonId: 2, title: 'Bob’s secret' });
    const foreign = await getDraft(
      request(`${BASE}/${bobs.id}`),
      forDraft(bobs.id),
    );
    const missing = await getDraft(request(`${BASE}/999`), forDraft(999));
    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await foreign.json()).toEqual(await missing.json());
  });

  it('the creator reads their own draft with its values', async () => {
    const mine = seed();
    const response = await getDraft(
      request(`${BASE}/${mine.id}`),
      forDraft(mine.id),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.draft.payload).toEqual(mine.payload);
    expect(body.draft).not.toHaveProperty('authorPersonId');
  });

  it('a draft is not found under another space’s address', async () => {
    const mine = seed({ spaceId: 6 });
    const response = await getDraft(
      request(`${BASE}/${mine.id}`),
      forDraft(mine.id, 'vault-test'),
    );
    expect(response.status).toBe(404);
  });

  it("someone else's draft cannot be changed", async () => {
    const bobs = seed({ authorPersonId: 2 });
    const response = await updateDraft(
      request(`${BASE}/${bobs.id}`, {
        method: 'PUT',
        body: { proposalType: 'deploy-funds', payload: { title: 'Taken' } },
      }),
      forDraft(bobs.id),
    );
    expect(response.status).toBe(404);
    expect(state.drafts[0]!.title).toBe('Fund the garden');
    expect(state.storeCalls).toEqual([
      { name: 'saveFormProposalDraft', authorPersonId: 1 },
    ]);
  });

  it("someone else's draft cannot be deleted", async () => {
    const bobs = seed({ authorPersonId: 2 });
    const response = await deleteDraft(
      request(`${BASE}/${bobs.id}`, { method: 'DELETE' }),
      forDraft(bobs.id),
    );
    expect(response.status).toBe(404);
    expect(state.drafts).toHaveLength(1);
    for (const call of state.storeCalls) expect(call.authorPersonId).toBe(1);
  });

  it('a draft cannot be deleted through another space’s address', async () => {
    const mine = seed({ spaceId: 6 });
    const response = await deleteDraft(
      request(`${BASE}/${mine.id}`, { method: 'DELETE' }),
      forDraft(mine.id, 'vault-test'),
    );
    expect(response.status).toBe(404);
    expect(state.drafts).toHaveLength(1);
  });

  it.each(['0', '-1', '1.5', 'abc', '1e3', '99999999999999999999'])(
    'a draft id that is not an id reads as not found: %s',
    async (id) => {
      const response = await getDraft(request(`${BASE}/${id}`), forDraft(id));
      expect(response.status).toBe(404);
      expect(state.storeCalls).toEqual([]);
    },
  );
});

describe('proposal drafts API: saving', () => {
  const body = {
    proposalType: 'deploy-funds',
    payload: { title: 'Fund the garden', description: 'Soil' },
  };

  it('creates a draft for the person of the token and answers 201 with its id', async () => {
    const response = await createDraft(
      request(BASE, { method: 'POST', body }),
      inSpace(),
    );
    expect(response.status).toBe(201);
    const { draft } = await response.json();
    expect(draft.id).toBe(1);
    expect(state.drafts[0]).toMatchObject({
      authorPersonId: 1,
      spaceId: 5,
      proposalType: 'deploy-funds',
      title: 'Fund the garden',
    });
  });

  it('an author or a space in the body is ignored', async () => {
    await createDraft(
      request(BASE, {
        method: 'POST',
        body: { ...body, authorPersonId: 2, spaceId: 6, personId: 2 },
      }),
      inSpace(),
    );
    expect(state.drafts[0]).toMatchObject({ authorPersonId: 1, spaceId: 5 });
  });

  it('someone who is not a member or delegate of the space cannot save a draft there', async () => {
    const created = await createDraft(
      request(BASE, { method: 'POST', body, token: 'token-carol' }),
      inSpace(),
    );
    expect(created.status).toBe(403);
    expect(state.drafts).toEqual([]);

    const theirs = seed({ authorPersonId: 3 });
    const updated = await updateDraft(
      request(`${BASE}/${theirs.id}`, {
        method: 'PUT',
        body,
        token: 'token-carol',
      }),
      forDraft(theirs.id),
    );
    expect(updated.status).toBe(403);
    expect(state.storeCalls).toEqual([]);
  });

  it('someone who left the space can still read and delete what they drafted there', async () => {
    const theirs = seed({ authorPersonId: 3 });
    const read = await getDraft(
      request(`${BASE}/${theirs.id}`, { token: 'token-carol' }),
      forDraft(theirs.id),
    );
    expect(read.status).toBe(200);
    const removed = await deleteDraft(
      request(`${BASE}/${theirs.id}`, {
        method: 'DELETE',
        token: 'token-carol',
      }),
      forDraft(theirs.id),
    );
    expect(removed.status).toBe(204);
    expect(state.drafts).toEqual([]);
  });

  it('updates the person’s own draft in place', async () => {
    const mine = seed();
    const response = await updateDraft(
      request(`${BASE}/${mine.id}`, {
        method: 'PUT',
        body: {
          proposalType: 'deploy-funds',
          payload: { title: 'Fund the orchard' },
        },
      }),
      forDraft(mine.id),
    );
    expect(response.status).toBe(200);
    expect(state.drafts).toHaveLength(1);
    expect(state.drafts[0]!.title).toBe('Fund the orchard');
  });

  it('a draft cannot be saved as another type or into another space', async () => {
    const mine = seed();
    const otherType = await updateDraft(
      request(`${BASE}/${mine.id}`, {
        method: 'PUT',
        body: { proposalType: 'airdrop', payload: { title: 'x' } },
      }),
      forDraft(mine.id),
    );
    expect(otherType.status).toBe(404);
    const otherSpace = await updateDraft(
      request(`/api/v1/spaces/sandbox/proposal-drafts/${mine.id}`, {
        method: 'PUT',
        body: { proposalType: 'deploy-funds', payload: { title: 'x' } },
      }),
      forDraft(mine.id, 'sandbox'),
    );
    expect(otherSpace.status).toBe(404);
    expect(state.drafts[0]).toMatchObject({
      spaceId: 5,
      proposalType: 'deploy-funds',
      title: 'Fund the garden',
    });
  });

  it.each([
    ['a type that does not exist', { proposalType: 'takeover', payload: {} }],
    ['no type', { payload: {} }],
    ['a body that is not an object', ['deploy-funds']],
    ['a body that is not JSON', '{not json'],
    ['values that are not an object', { proposalType: 'airdrop', payload: 3 }],
  ])('answers 400 for %s', async (_, bad) => {
    const response = await createDraft(
      request(BASE, { method: 'POST', body: bad }),
      inSpace(),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('invalid_input');
    expect(state.drafts).toEqual([]);
  });
});

describe('proposal drafts API: a save builds on the save the form last saw', () => {
  const put = (
    draftId: number,
    body: Record<string, unknown>,
    token = 'token-alice',
  ) =>
    updateDraft(
      request(`${BASE}/${draftId}`, { method: 'PUT', body, token }),
      forDraft(draftId),
    );

  it('a save that names the current save replaces the draft and answers its new time', async () => {
    const mine = seed();
    const response = await put(mine.id, {
      proposalType: 'deploy-funds',
      payload: { title: 'Fund the orchard' },
      expectedUpdatedAt: '2026-12-02T00:00:00.000Z',
    });
    expect(response.status).toBe(200);
    const { draft } = await response.json();
    expect(draft.updatedAt).not.toBe('2026-12-02T00:00:00.000Z');
    expect(state.drafts[0]!.title).toBe('Fund the orchard');
  });

  it('a stale save is refused with 409 and the stored draft, and changes nothing', async () => {
    const mine = seed({
      title: 'Saved in another tab',
      payload: { title: 'Saved in another tab', description: 'Newer' },
      updatedAt: '2026-12-03T00:00:00.000Z',
    });
    const response = await put(mine.id, {
      proposalType: 'deploy-funds',
      payload: { title: 'Older text' },
      expectedUpdatedAt: '2026-12-02T00:00:00.000Z',
    });
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe('conflict');
    expect(body.draft).toMatchObject({
      id: mine.id,
      updatedAt: '2026-12-03T00:00:00.000Z',
      payload: { title: 'Saved in another tab', description: 'Newer' },
    });
    expect(state.drafts).toHaveLength(1);
    expect(state.drafts[0]).toMatchObject({
      title: 'Saved in another tab',
      payload: { title: 'Saved in another tab', description: 'Newer' },
      updatedAt: '2026-12-03T00:00:00.000Z',
    });
  });

  it('two saves from the same time: the first is stored, the second is refused', async () => {
    const mine = seed();
    const body = (title: string) => ({
      proposalType: 'deploy-funds',
      payload: { title },
      expectedUpdatedAt: '2026-12-02T00:00:00.000Z',
    });
    expect((await put(mine.id, body('From tab one'))).status).toBe(200);
    expect((await put(mine.id, body('From tab two'))).status).toBe(409);
    expect(state.drafts[0]!.title).toBe('From tab one');
  });

  it("someone else's draft is still not found, with or without a time, and is not given out", async () => {
    const bobs = seed({ authorPersonId: 2, title: 'Bob’s secret' });
    for (const expectedUpdatedAt of [
      undefined,
      '2026-12-02T00:00:00.000Z',
      '2026-12-01T00:00:00.000Z',
    ]) {
      const response = await put(bobs.id, {
        proposalType: 'deploy-funds',
        payload: { title: 'Taken' },
        ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
      });
      expect(response.status).toBe(404);
      expect(JSON.stringify(await response.json())).not.toContain('secret');
    }
    expect(state.drafts[0]!.title).toBe('Bob’s secret');
    for (const call of state.storeCalls) expect(call.authorPersonId).toBe(1);
  });

  it('a save without a time is still taken (a page loaded before this check existed)', async () => {
    const mine = seed();
    const response = await put(mine.id, {
      proposalType: 'deploy-funds',
      payload: { title: 'No time given' },
    });
    expect(response.status).toBe(200);
    expect(state.drafts[0]!.title).toBe('No time given');
  });

  it.each([
    ['not a date', 'yesterday'],
    ['a number', 1_796_169_600_000],
    ['a date without a time', '2026-12-02'],
    ['an object', { $gt: '' }],
    ['an empty string', ''],
  ])('answers 400 for a time that is %s, and saves nothing', async (_, bad) => {
    const mine = seed();
    const response = await put(mine.id, {
      proposalType: 'deploy-funds',
      payload: { title: 'x' },
      expectedUpdatedAt: bad,
    });
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('invalid_input');
    expect(state.drafts[0]!.title).toBe('Fund the garden');
    expect(state.storeCalls).toEqual([]);
  });
});

describe('proposal drafts API: deleting', () => {
  it('removes the person’s own draft and answers 204; a second delete is not found', async () => {
    const mine = seed();
    const first = await deleteDraft(
      request(`${BASE}/${mine.id}`, { method: 'DELETE' }),
      forDraft(mine.id),
    );
    expect(first.status).toBe(204);
    expect(state.drafts).toEqual([]);
    const second = await deleteDraft(
      request(`${BASE}/${mine.id}`, { method: 'DELETE' }),
      forDraft(mine.id),
    );
    expect(second.status).toBe(404);
  });
});

describe('proposal drafts API: how it reaches the database', () => {
  const dir = path.resolve(__dirname, '..');
  it.each(['_lib.ts', 'route.ts', '[draftId]/route.ts'])(
    '%s takes its connection from connectionFor, not the shared db',
    (file) => {
      const source = readFileSync(path.join(dir, file), 'utf8');
      expect(source).not.toMatch(/@hypha-platform\/storage-postgres/);
    },
  );
});
