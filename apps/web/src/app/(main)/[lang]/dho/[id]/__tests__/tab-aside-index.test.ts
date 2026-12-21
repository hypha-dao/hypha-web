import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

import TabAsideDefault from '../@aside/[tab]/default';
import TabAsideIndex from '../@aside/[tab]/page';

describe('shared tab aside', () => {
  it('rejects a tab that has no static aside page', () => {
    expect(() => TabAsideIndex()).toThrow('NEXT_NOT_FOUND');
  });

  it('keeps the soft-navigation fallback empty', () => {
    expect(TabAsideDefault()).toBeNull();
  });
});
