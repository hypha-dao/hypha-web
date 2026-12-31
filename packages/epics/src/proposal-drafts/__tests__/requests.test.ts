import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveProposalDraftRequest } from '../requests';

const fetchMock = vi.fn();

function answer(status: number, body: unknown) {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

const sent = () => {
  const [url, init] = fetchMock.mock.calls.at(-1)! as [string, RequestInit];
  return { url, method: init.method, body: JSON.parse(String(init.body)) };
};

const base = {
  spaceSlug: 'vault-test',
  proposalType: 'deploy-funds' as const,
  payload: { title: 'Fund the garden' },
  getAccessToken: async () => 'token',
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('saveProposalDraftRequest', () => {
  it('an update names the save it builds on, and gives back the time of this one', async () => {
    answer(200, { draft: { id: 7, updatedAt: '2026-12-05T10:00:00.000Z' } });
    const reply = await saveProposalDraftRequest({
      ...base,
      draftId: 7,
      expectedUpdatedAt: '2026-12-02T00:00:00.000Z',
    });
    expect(sent()).toEqual({
      url: '/api/v1/spaces/vault-test/proposal-drafts/7',
      method: 'PUT',
      body: {
        proposalType: 'deploy-funds',
        payload: { title: 'Fund the garden' },
        expectedUpdatedAt: '2026-12-02T00:00:00.000Z',
      },
    });
    expect(reply).toEqual({
      ok: true,
      id: 7,
      updatedAt: '2026-12-05T10:00:00.000Z',
    });
  });

  it('a create names no earlier save, and gives back the time of its own', async () => {
    answer(201, { draft: { id: 12, updatedAt: '2026-12-05T10:00:00.000Z' } });
    const reply = await saveProposalDraftRequest({
      ...base,
      expectedUpdatedAt: '2026-12-02T00:00:00.000Z',
    });
    expect(sent().method).toBe('POST');
    expect(sent().body).not.toHaveProperty('expectedUpdatedAt');
    expect(reply).toEqual({
      ok: true,
      id: 12,
      updatedAt: '2026-12-05T10:00:00.000Z',
    });
  });

  it('a refusal comes back with its status: 409 for a draft saved elsewhere', async () => {
    answer(409, { code: 'conflict', draft: { id: 7 } });
    expect(
      await saveProposalDraftRequest({
        ...base,
        draftId: 7,
        expectedUpdatedAt: '2026-12-02T00:00:00.000Z',
      }),
    ).toEqual({ ok: false, status: 409 });
  });
});
