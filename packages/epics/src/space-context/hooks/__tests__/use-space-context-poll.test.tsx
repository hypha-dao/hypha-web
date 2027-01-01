// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Compass cards re-read the sections live while one is on voting. A
 * reader that does not show section status can pass its own pace.
 */

type Overview = { sections: Array<{ status: string }> };
type SwrOptions = {
  revalidateOnFocus?: boolean;
  refreshInterval?: (latest: Overview | undefined) => number;
};

const swr = vi.hoisted(() => ({
  calls: [] as Array<{ key: unknown; options: SwrOptions | undefined }>,
}));

vi.mock('swr', () => ({
  default: (key: unknown, _fetcher: unknown, options?: SwrOptions) => {
    void _fetcher;
    swr.calls.push({ key, options });
    return {
      data: undefined,
      error: undefined,
      isLoading: true,
      isValidating: true,
      mutate: async () => undefined,
    };
  },
  mutate: async () => undefined,
}));

vi.mock('@hypha-platform/authentication', () => {
  const auth = {
    getAccessToken: async () => null,
    user: { id: 'viewer-987654321' },
    isLoading: false,
  };
  return { useAuthentication: () => auth };
});

import { POLL } from '@hypha-platform/core/client';
import { useSpaceContext } from '../use-space-context';

const lastOptions = () => swr.calls[swr.calls.length - 1]!.options!;

describe('useSpaceContext re-read pace', () => {
  beforeEach(() => {
    swr.calls.length = 0;
  });
  afterEach(() => {
    cleanup();
  });

  it('is live by default while a section is on voting, and off otherwise', () => {
    renderHook(() => useSpaceContext('sandbox'));

    const { refreshInterval, revalidateOnFocus } = lastOptions();
    expect(revalidateOnFocus).toBe(true);
    expect(
      refreshInterval!({
        sections: [{ status: 'ratified' }, { status: 'proposed' }],
      }),
    ).toBe(POLL.LIVE);
    expect(refreshInterval!({ sections: [{ status: 'ratified' }] })).toBe(0);
    expect(refreshInterval!(undefined)).toBe(0);
  });

  it("uses the reader's own pace when one is passed", () => {
    const own = (latest: Overview | undefined) => (latest ? 0 : 987_654_321);
    renderHook(() =>
      useSpaceContext('sandbox', {
        refreshInterval: own as never,
      }),
    );

    const { refreshInterval, revalidateOnFocus } = lastOptions();
    expect(revalidateOnFocus).toBe(true);
    expect(refreshInterval!(undefined)).toBe(987_654_321);
    expect(refreshInterval!({ sections: [{ status: 'proposed' }] })).toBe(0);
  });
});
