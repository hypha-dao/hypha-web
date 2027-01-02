import { describe, expect, it, vi } from 'vitest';
import { unstable_serialize } from 'swr';

import { loadProposalSeed } from '../proposal-seed';
import { proposalSeedFallback } from '../proposal-seed-fallback';

vi.mock('@hypha-platform/core/server', () => ({
  connectionFor: vi.fn(),
  findDocumentBySlug: vi.fn(),
  web3Client: { readContract: vi.fn() },
}));
vi.mock('@hypha-platform/core/client', () => ({
  getProposalDetails: vi.fn(),
}));

const SLUG = 'ratify: mission #1';
const row = {
  id: 987_654_321,
  slug: SLUG,
  title: 'Mission',
  web3ProposalId: 4242,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};
const core = [1n, 2n, 3n, false, false, 5n, 6n, 7n, '0xabc', []] as const;

describe('loadProposalSeed', () => {
  it('gives the document as the request would, and the on-chain state', async () => {
    const readProposalCore = vi.fn(async () => core);
    const seed = await loadProposalSeed(SLUG, {
      findDocument: async () => row,
      readProposalCore,
      waitMs: 1000,
    });

    expect(seed?.document).toEqual({
      ...row,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(readProposalCore).toHaveBeenCalledWith(4242n);
    expect(seed?.proposalCore).toBe(core);
  });

  it('gives nothing for a document that does not exist or cannot be read', async () => {
    const readProposalCore = vi.fn(async () => core);
    await expect(
      loadProposalSeed(SLUG, {
        findDocument: async () => null,
        readProposalCore,
        waitMs: 1000,
      }),
    ).resolves.toBeNull();

    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(
      loadProposalSeed(SLUG, {
        findDocument: async () => {
          throw new Error('database down');
        },
        readProposalCore,
        waitMs: 1000,
      }),
    ).resolves.toBeNull();
    log.mockRestore();
    expect(readProposalCore).not.toHaveBeenCalled();
  });

  it('does not read the chain for a document without a proposal', async () => {
    const readProposalCore = vi.fn(async () => core);
    const seed = await loadProposalSeed(SLUG, {
      findDocument: async () => ({ ...row, web3ProposalId: null }),
      readProposalCore,
      waitMs: 1000,
    });

    expect(readProposalCore).not.toHaveBeenCalled();
    expect(seed).not.toHaveProperty('proposalCore');
  });

  it('leaves the on-chain state out when the read fails or is slow', async () => {
    const failed = await loadProposalSeed(SLUG, {
      findDocument: async () => row,
      readProposalCore: async () => {
        throw new Error('rpc down');
      },
      waitMs: 1000,
    });
    expect(failed?.document.id).toBe(987_654_321);
    expect(failed).not.toHaveProperty('proposalCore');

    const slow = await loadProposalSeed(SLUG, {
      findDocument: async () => row,
      readProposalCore: () => new Promise(() => undefined),
      waitMs: 0,
    });
    expect(slow?.document.id).toBe(987_654_321);
    expect(slow).not.toHaveProperty('proposalCore');
  });
});

describe('proposalSeedFallback', () => {
  it('keys the seed as the screen keys its requests', async () => {
    const seed = await loadProposalSeed(SLUG, {
      findDocument: async () => row,
      readProposalCore: async () => core,
      waitMs: 1000,
    });

    expect(proposalSeedFallback(seed)).toEqual({
      [unstable_serialize(['/api/v1/documents/ratify%3A%20mission%20%231/'])]:
        seed?.document,
      [unstable_serialize([4242, 'proposalDetails'])]: core,
    });
  });

  it('is empty without a seed', () => {
    expect(proposalSeedFallback(null)).toEqual({});
  });
});
