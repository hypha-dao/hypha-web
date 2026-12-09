import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findSpaceById: vi.fn(),
  authorizeSpacePanelInteraction: vi.fn(),
  updateSpaceConfigurationById: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@hypha-platform/core/server', () => ({ ...mocks }));
// The client barrel pulls in the whole core package; load only the real
// update schema the route parses with.
vi.mock('@hypha-platform/core/client', async () => {
  const { schemaUpdateSpace } = await vi.importActual<
    typeof import('../../../../../../../../../packages/core/src/space/validation')
  >('../../../../../../../../../packages/core/src/space/validation');
  return { schemaUpdateSpace };
});
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));

import { PATCH } from '../route';

const patch = (body: unknown) =>
  PATCH(
    new Request('http://localhost/api/v1/spaces/configuration', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token',
      },
      body: JSON.stringify(body),
    }) as never,
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.findSpaceById.mockResolvedValue({ id: 4, slug: 'garden' });
  mocks.authorizeSpacePanelInteraction.mockResolvedValue({
    authorized: true,
    person: { id: 7 },
  });
  mocks.updateSpaceConfigurationById.mockResolvedValue({
    originalSpace: { id: 4, slug: 'garden' },
    updatedSpace: { id: 4, slug: 'garden' },
  });
});

describe('PATCH /api/v1/spaces/configuration', () => {
  it('leaves the on-chain id and address out of the update', async () => {
    const response = await patch({
      id: 4,
      title: 'Orchard',
      web3SpaceId: 99,
      address: '0x0000000000000000000000000000000000000001',
    });

    expect(response.status).toBe(200);
    expect(mocks.updateSpaceConfigurationById).toHaveBeenCalledWith(
      { id: 4, title: 'Orchard' },
      { db: { name: 'db' } },
    );
  });

  it('still accepts the settings payload with an empty address', async () => {
    const response = await patch({
      id: 4,
      title: 'Orchard',
      description: 'A place to grow',
      parentId: null,
      categories: [],
      links: [],
      flags: [],
      address: '',
    });

    expect(response.status).toBe(200);
    const [input] = mocks.updateSpaceConfigurationById.mock.calls[0];
    expect(input).not.toHaveProperty('address');
    expect(input).not.toHaveProperty('web3SpaceId');
  });
});
