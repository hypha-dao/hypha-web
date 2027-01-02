import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  findSpaceBySlug: vi.fn(),
  findSpaceShellBySlug: vi.fn(),
  findAllDocumentsBySpaceSlugWithoutPagination: vi.fn(),
  getOrder: vi.fn(),
  checkSpaceAccess: vi.fn(),
  db: { name: 'documents-all-db' },
}));

const { db } = mocks;

vi.mock('@hypha-platform/storage-postgres', () => ({ db: mocks.db }));
vi.mock('@hypha-platform/core/server', () => ({
  findSpaceBySlug: mocks.findSpaceBySlug,
  findSpaceShellBySlug: mocks.findSpaceShellBySlug,
  findAllDocumentsBySpaceSlugWithoutPagination:
    mocks.findAllDocumentsBySpaceSlugWithoutPagination,
  getOrder: mocks.getOrder,
}));
vi.mock('@web/utils/check-space-access', () => ({
  checkSpaceAccess: mocks.checkSpaceAccess,
}));

import { GET } from '../route';

const request = (query = '') =>
  new NextRequest(
    `http://localhost/api/v1/spaces/garden/documents/all${query}`,
  );
const get = (req = request()) =>
  GET(req, { params: Promise.resolve({ spaceSlug: 'garden' }) });

const documents = [
  { id: 1, title: 'First' },
  { id: 2, title: 'Second' },
];
const order = [{ name: 'createdAt', dir: 'desc' }];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findSpaceShellBySlug.mockResolvedValue({ id: 5, web3SpaceId: 42 });
  mocks.checkSpaceAccess.mockResolvedValue({ hasAccess: true });
  mocks.getOrder.mockReturnValue(order);
  mocks.findAllDocumentsBySpaceSlugWithoutPagination.mockResolvedValue(
    documents,
  );
});

describe('GET all documents of a space', () => {
  it('resolves the space from its row only, not with every member and document', async () => {
    const res = await get(request('?order=-createdAt'));

    expect(res.status).toBe(200);
    expect(mocks.findSpaceShellBySlug).toHaveBeenCalledTimes(1);
    expect(mocks.findSpaceShellBySlug).toHaveBeenCalledWith(
      { slug: 'garden' },
      { db },
    );
    expect(mocks.findSpaceBySlug).not.toHaveBeenCalled();
  });

  it('returns the documents of the space in the requested order', async () => {
    const res = await get(request('?order=-createdAt'));

    await expect(res.json()).resolves.toEqual(documents);
    expect(mocks.getOrder).toHaveBeenCalledWith('-createdAt');
    expect(
      mocks.findAllDocumentsBySpaceSlugWithoutPagination,
    ).toHaveBeenCalledWith({ spaceSlug: 'garden', order }, { db });
  });

  it('checks access against the on-chain id of the space', async () => {
    const req = request();
    await get(req);

    expect(mocks.checkSpaceAccess).toHaveBeenCalledWith(req, 42);
  });

  it('skips the access check for a space that is not on-chain', async () => {
    mocks.findSpaceShellBySlug.mockResolvedValue({ id: 5, web3SpaceId: null });

    const res = await get();

    expect(res.status).toBe(200);
    expect(mocks.checkSpaceAccess).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown space and reads no documents', async () => {
    mocks.findSpaceShellBySlug.mockResolvedValue(null);

    const res = await get();

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: 'Space not found' });
    expect(
      mocks.findAllDocumentsBySpaceSlugWithoutPagination,
    ).not.toHaveBeenCalled();
  });

  it('returns the access refusal unchanged and reads no documents', async () => {
    mocks.checkSpaceAccess.mockResolvedValue({
      hasAccess: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    });

    const res = await get();

    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: 'Forbidden' });
    expect(
      mocks.findAllDocumentsBySpaceSlugWithoutPagination,
    ).not.toHaveBeenCalled();
  });
});
