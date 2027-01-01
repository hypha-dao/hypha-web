// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDbSpaces } from '../use-db-spaces';

/**
 * The space switcher and the proposal detail both read the list of every
 * space. They must share one cache entry: the list is large, and a second
 * key made a screen with both download it twice.
 */

const ALL_SPACES = '/api/v1/spaces?parentOnly=false';
const SPACE = { id: 987_654_321, slug: 'sandbox', title: 'Sandbox' };

function SwitcherReader() {
  const { data = [] } = useSWR<(typeof SPACE)[]>(ALL_SPACES, (url: string) =>
    fetch(url).then((response) => response.json()),
  );
  return <span data-testid="switcher">{data.length}</span>;
}

function DetailReader({ web3SpaceIds }: { web3SpaceIds?: number[] }) {
  const { spaces } = useDbSpaces(
    web3SpaceIds ? { web3SpaceIds } : { parentOnly: false },
  );
  return <span data-testid="detail">{spaces.length}</span>;
}

function renderFresh(children: React.ReactNode) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 60_000 }}>
      {children}
    </SWRConfig>,
  );
}

function stubSpacesFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    void input;
    return {
      ok: true,
      json: async () => [SPACE],
    } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('useDbSpaces', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('downloads the list of every space once for the switcher and the detail', async () => {
    const fetchMock = stubSpacesFetch();

    renderFresh(
      <>
        <SwitcherReader />
        <DetailReader />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('detail').textContent).toBe('1');
    });
    expect(screen.getByTestId('switcher').textContent).toBe('1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(ALL_SPACES);
  });

  it('keeps a filtered read apart from the full list', async () => {
    const fetchMock = stubSpacesFetch();

    renderFresh(
      <>
        <SwitcherReader />
        <DetailReader web3SpaceIds={[7, 9]} />
      </>,
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    const urls = fetchMock.mock.calls.map((call) => String(call[0])).sort();
    expect(urls).toEqual([ALL_SPACES, '/api/v1/spaces?web3SpaceIds=7%2C9']);
  });
});
