// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@privy-io/wagmi', () => ({
  WagmiProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('../config', () => ({ config: {} }));

import { EvmProvider } from '../provider';

/** The query client each render of the tree was given. */
function renderProbe() {
  const seen: QueryClient[] = [];
  function Probe() {
    seen.push(useQueryClient());
    return null;
  }
  const tree = () => (
    <EvmProvider>
      <Probe />
    </EvmProvider>
  );
  return { seen, tree };
}

describe('EvmProvider', () => {
  afterEach(cleanup);

  it('keeps one query client, and its cache, when the root renders again', () => {
    const { seen, tree } = renderProbe();
    const view = render(tree());
    const first = seen[0]!;
    first.setQueryData(['readContract', 'sentinel'], 'cached-read');

    view.rerender(tree());
    view.rerender(tree());

    expect(seen.length).toBeGreaterThanOrEqual(3);
    for (const client of seen) expect(client).toBe(first);
    expect(seen.at(-1)!.getQueryData(['readContract', 'sentinel'])).toBe(
      'cached-read',
    );
  });

  it('gives each provider its own client', () => {
    const a = renderProbe();
    const b = renderProbe();
    render(a.tree());
    render(b.tree());
    expect(a.seen[0]).not.toBe(b.seen[0]);
  });
});
