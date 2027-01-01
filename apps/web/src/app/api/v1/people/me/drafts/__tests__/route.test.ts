import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  listMyDrafts: vi.fn(),
  resolvePersonFromAuthToken: vi.fn(),
  connectionFor: vi.fn(() => ({ connection: true })),
}));

vi.mock('@hypha-platform/core/server', () => ({
  MY_DRAFTS_SPACES_MAX: 200,
  listMyDrafts: mocks.listMyDrafts,
  resolvePersonFromAuthToken: mocks.resolvePersonFromAuthToken,
  connectionFor: mocks.connectionFor,
}));

import { GET } from '../route';

const item = {
  id: 'proposal:12',
  kind: 'proposal',
  title: 'Fund the garden',
  proposalType: 'deploy-funds',
  spaceId: 5,
  spaceSlug: 'vault-test',
  spaceName: 'Vault Test',
  resumeUrl: '/en/dho/vault-test/agreements/create/deploy-funds?draft=12',
  updatedAt: '2026-12-02T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
};

function request(query = '', token: string | null = 'token'): NextRequest {
  return new NextRequest(`http://localhost/api/v1/people/me/drafts${query}`, {
    headers: token === null ? {} : { Authorization: `Bearer ${token}` },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolvePersonFromAuthToken.mockResolvedValue({ id: 7 });
  mocks.listMyDrafts.mockResolvedValue([item]);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('GET /api/v1/people/me/drafts', () => {
  it('answers 401 without a token, and lists nothing', async () => {
    const response = await GET(request('', null));
    expect(response.status).toBe(401);
    expect(mocks.listMyDrafts).not.toHaveBeenCalled();
  });

  it('answers 401 for a token that names nobody', async () => {
    mocks.resolvePersonFromAuthToken.mockResolvedValue(null);
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(mocks.listMyDrafts).not.toHaveBeenCalled();
  });

  it('lists the drafts of the person of the token', async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ drafts: [item] });
    expect(mocks.listMyDrafts).toHaveBeenCalledWith(
      { personId: 7, lang: undefined, limit: undefined },
      { db: { connection: true } },
    );
    expect(mocks.connectionFor).toHaveBeenCalledWith({
      actor: { kind: 'service', name: 'my-drafts' },
    });
  });

  it('a person in the query is ignored: the token decides', async () => {
    await GET(
      request('?personId=2&authorPersonId=2&includeInvitedQuestDrafts=1'),
    );
    expect(mocks.listMyDrafts).toHaveBeenCalledWith(
      { personId: 7, lang: undefined, limit: undefined },
      expect.anything(),
    );
  });

  it('passes a language and a limit, and drops ones that are not valid', async () => {
    await GET(request('?lang=de&limit=5'));
    expect(mocks.listMyDrafts).toHaveBeenLastCalledWith(
      { personId: 7, lang: 'de', limit: 5 },
      expect.anything(),
    );
    await GET(request('?lang=../../x&limit=-3'));
    expect(mocks.listMyDrafts).toHaveBeenLastCalledWith(
      { personId: 7, lang: undefined, limit: undefined },
      expect.anything(),
    );
    await GET(request('?limit=abc'));
    expect(mocks.listMyDrafts).toHaveBeenLastCalledWith(
      { personId: 7, lang: undefined, limit: undefined },
      expect.anything(),
    );
  });

  it('passes the chosen spaces on, each once, and the person still comes from the token', async () => {
    await GET(
      request(
        '?space=vault-test&space=%20sandbox%20&space=vault-test&space=&personId=2',
      ),
    );
    expect(mocks.listMyDrafts).toHaveBeenLastCalledWith(
      {
        personId: 7,
        lang: undefined,
        limit: undefined,
        spaceSlugs: ['vault-test', 'sandbox'],
      },
      expect.anything(),
    );
  });

  it('lists every space when no space is named, or only blank ones', async () => {
    await GET(request());
    expect(mocks.listMyDrafts.mock.lastCall?.[0].spaceSlugs).toBeUndefined();
    await GET(request('?space=&space=%20'));
    expect(mocks.listMyDrafts.mock.lastCall?.[0].spaceSlugs).toBeUndefined();
  });

  it('refuses more spaces than a person picks, and lists nothing', async () => {
    const query = Array.from({ length: 201 }, (_, index) => `space=s-${index}`);
    const response = await GET(request(`?${query.join('&')}`));
    expect(response.status).toBe(400);
    expect(mocks.listMyDrafts).not.toHaveBeenCalled();
    expect(mocks.resolvePersonFromAuthToken).not.toHaveBeenCalled();

    const atCap = await GET(request(`?${query.slice(0, 200).join('&')}`));
    expect(atCap.status).toBe(200);
    expect(mocks.listMyDrafts.mock.lastCall?.[0].spaceSlugs).toHaveLength(200);
  });

  it('answers 500 without detail when the list fails', async () => {
    mocks.listMyDrafts.mockRejectedValue(
      new Error('connection refused at 10.0.0.1'),
    );
    const response = await GET(request());
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('10.0.0.1');
  });
});
