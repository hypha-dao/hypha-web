import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  findSpaceShellBySlug: vi.fn(),
  syncSpaceCoreContributorProposalStatuses: vi.fn(),
  listSpaceCoreContributorLatestUpdateTimes: vi.fn(),
  checkSpaceAccess: vi.fn(),
}));

const db = { name: 'core-contributors-db' };

vi.mock('@hypha-platform/core/server', () => ({
  connectionFor: () => db,
  findSpaceShellBySlug: mocks.findSpaceShellBySlug,
  syncSpaceCoreContributorProposalStatuses:
    mocks.syncSpaceCoreContributorProposalStatuses,
  listSpaceCoreContributorLatestUpdateTimes:
    mocks.listSpaceCoreContributorLatestUpdateTimes,
}));
vi.mock('@web/utils/check-space-access', () => ({
  checkSpaceAccess: mocks.checkSpaceAccess,
}));

import { GET } from '../route';

const request = () =>
  new NextRequest('http://localhost/api/v1/spaces/garden/core-contributors');
const get = (req = request()) =>
  GET(req, { params: Promise.resolve({ spaceSlug: 'garden' }) });

const contributors = [
  { id: 1, status: 'active', person: { id: 11 } },
  { id: 2, status: 'active', person: { id: 12 } },
  { id: 3, status: 'expired', person: { id: 13 } },
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findSpaceShellBySlug.mockResolvedValue({ id: 5, web3SpaceId: 42 });
  mocks.checkSpaceAccess.mockResolvedValue({ hasAccess: true });
  mocks.syncSpaceCoreContributorProposalStatuses.mockResolvedValue({
    spaceSlug: 'garden',
    contributors,
  });
  mocks.listSpaceCoreContributorLatestUpdateTimes.mockResolvedValue({
    11: '2026-06-15T10:00:00.000Z',
  });
});

describe('GET space core contributors', () => {
  it('keeps the overview as it was and adds when each person last posted an update', async () => {
    const res = await get();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      spaceSlug: 'garden',
      contributors,
      latestUpdateAtByPersonId: { 11: '2026-06-15T10:00:00.000Z' },
    });
  });

  it('reads the update times once for the whole space, not once per contributor', async () => {
    await get();

    expect(
      mocks.listSpaceCoreContributorLatestUpdateTimes,
    ).toHaveBeenCalledTimes(1);
    expect(
      mocks.listSpaceCoreContributorLatestUpdateTimes,
    ).toHaveBeenCalledWith({ spaceId: 5 }, { db });
  });

  it('returns an empty map when nobody has posted an update', async () => {
    mocks.listSpaceCoreContributorLatestUpdateTimes.mockResolvedValue({});

    const body = await (await get()).json();

    expect(body.latestUpdateAtByPersonId).toEqual({});
    expect(body.contributors).toEqual(contributors);
  });

  it('checks access to the space first and reads nothing for a caller it refuses', async () => {
    mocks.checkSpaceAccess.mockResolvedValue({
      hasAccess: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    });
    const req = request();

    const res = await get(req);

    expect(res.status).toBe(403);
    expect(mocks.checkSpaceAccess).toHaveBeenCalledWith(req, 42);
    expect(
      mocks.syncSpaceCoreContributorProposalStatuses,
    ).not.toHaveBeenCalled();
    expect(
      mocks.listSpaceCoreContributorLatestUpdateTimes,
    ).not.toHaveBeenCalled();
  });

  it('is a 404 that reads no updates when the space does not exist', async () => {
    mocks.findSpaceShellBySlug.mockResolvedValue(null);

    const res = await get();

    expect(res.status).toBe(404);
    expect(mocks.checkSpaceAccess).not.toHaveBeenCalled();
    expect(
      mocks.listSpaceCoreContributorLatestUpdateTimes,
    ).not.toHaveBeenCalled();
  });
});
