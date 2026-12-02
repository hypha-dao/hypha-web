import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({}));

/**
 * The account id stays off the domain `Person` (#790). A caller whose person came from the mapper
 * alone (the MCP's) therefore has no `sub` (only the web auth gates add it back), and a feature that passes it on silently never matches (#2610 batch 3b: every
 * comment failed with "chat is not connected"). Look the person up by `id` in the data layer.
 */
describe('mapToDomainPerson', () => {
  it('never carries the account id, even when the row has it', async () => {
    const { mapToDomainPerson } = await import('../server/queries');
    const person = mapToDomainPerson({
      id: 7,
      slug: 'ana',
      sub: 'did:privy:abc123',
      createdAt: new Date(0),
      updatedAt: new Date(0),
    } as never);
    expect(person.id).toBe(7);
    expect(person.sub).toBeUndefined();
  });
});
