import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { hasAnotherBridgePage } from '../collect-deposits';

describe('hasAnotherBridgePage', () => {
  it('continues when Bridge omits has_more on a non-empty page', () => {
    expect(hasAnotherBridgePage({ data: [{ id: 'va-1' }] })).toBe(true);
    expect(
      hasAnotherBridgePage({ data: [{ id: 'va-1' }], has_more: true }),
    ).toBe(true);
  });

  it('stops on an empty page or an explicit false', () => {
    expect(hasAnotherBridgePage({ data: [] })).toBe(false);
    expect(hasAnotherBridgePage({ data: [], has_more: true })).toBe(false);
    expect(
      hasAnotherBridgePage({ data: [{ id: 'va-1' }], has_more: false }),
    ).toBe(false);
  });
});
