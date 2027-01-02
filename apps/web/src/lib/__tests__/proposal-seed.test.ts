import { describe, expect, it, vi } from 'vitest';
import { unstable_serialize } from 'swr';

import { loadProposalSeed, loadProposalSeedParts } from '../proposal-seed';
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

describe('loadProposalSeedParts', () => {
  it('answers with the document while the chain has not answered', async () => {
    let answerChain: (value: unknown) => void = () => undefined;
    const findDocument = vi.fn(async () => row);
    const readProposalCore = vi.fn(
      () =>
        new Promise<unknown>((resolve) => {
          answerChain = resolve;
        }),
    );
    const parts = loadProposalSeedParts(SLUG, {
      findDocument,
      readProposalCore,
      waitMs: 60_000,
    });

    const document = await parts.document;
    expect(document).toEqual({
      ...row,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    let seedSettled = false;
    void parts.seed.then(() => {
      seedSettled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(seedSettled).toBe(false);

    answerChain(core);
    const seed = await parts.seed;
    expect(seed?.document).toBe(document);
    expect(seed?.proposalCore).toBe(core);
    // One read of each for both answers.
    expect(findDocument).toHaveBeenCalledTimes(1);
    expect(readProposalCore).toHaveBeenCalledTimes(1);
  });

  it('answers null twice for a document that cannot be read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const parts = loadProposalSeedParts(SLUG, {
      findDocument: async () => {
        throw new Error('database down');
      },
      readProposalCore: async () => core,
      waitMs: 1000,
    });
    await expect(parts.document).resolves.toBeNull();
    await expect(parts.seed).resolves.toBeNull();
    log.mockRestore();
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
