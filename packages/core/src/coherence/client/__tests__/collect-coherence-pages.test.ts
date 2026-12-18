import { describe, expect, it, vi } from 'vitest';

import { collectCoherencePages } from '../collect-coherence-pages';

describe('collectCoherencePages', () => {
  it('stops after the first page when the opening strip asks for one', async () => {
    const fetchPage = vi.fn(async (page: number) => ({
      data: [page],
      hasNextPage: true,
    }));

    await expect(collectCoherencePages(fetchPage, true)).resolves.toEqual([1]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(1);
  });

  it('walks every page when the caller wants the catalog', async () => {
    const fetchPage = vi.fn(async (page: number) => ({
      data: [page],
      hasNextPage: page < 3,
    }));

    await expect(collectCoherencePages(fetchPage, false)).resolves.toEqual([
      1, 2, 3,
    ]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });
});
