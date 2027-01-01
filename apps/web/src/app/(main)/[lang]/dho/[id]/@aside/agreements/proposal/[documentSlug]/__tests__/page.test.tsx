// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The server page hands the overlay the space row it already has, so the
 * overlay does not wait for its own space request. Without a row the overlay
 * is still rendered and resolves the space on the client.
 */

const getSpaceShell = vi.hoisted(() => vi.fn());
vi.mock('@web/lib/space-shell', () => ({ getSpaceShell }));

vi.mock('../proposal-overlay', () => ({
  ProposalOverlay: ({ space }: { space?: unknown }) => (
    <div data-testid="overlay" data-space={JSON.stringify(space ?? null)} />
  ),
}));

import ProposalAsidePage from '../page';

async function handedSpace(slug = 'demo') {
  const page = await ProposalAsidePage({
    params: Promise.resolve({ id: slug }),
  });
  render(page);
  return JSON.parse(
    screen.getByTestId('overlay').getAttribute('data-space') ?? 'null',
  );
}

beforeEach(() => {
  getSpaceShell.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('proposal aside page', () => {
  it('hands the overlay the slug, on-chain id and banner of the space', async () => {
    getSpaceShell.mockResolvedValue({
      id: 7,
      slug: 'demo',
      title: 'Demo',
      web3SpaceId: 987_654_321,
      leadImage: 'https://files.example/banner.png',
    });

    expect(await handedSpace('demo')).toEqual({
      slug: 'demo',
      web3SpaceId: 987_654_321,
      leadImage: 'https://files.example/banner.png',
    });
    expect(getSpaceShell).toHaveBeenCalledWith('demo');
  });

  it('says so when the space has no on-chain id or banner', async () => {
    getSpaceShell.mockResolvedValue({ id: 7, slug: 'demo', title: 'Demo' });

    expect(await handedSpace()).toEqual({
      slug: 'demo',
      web3SpaceId: null,
      leadImage: null,
    });
  });

  it('still renders the overlay when the space is not found', async () => {
    getSpaceShell.mockResolvedValue(null);

    expect(await handedSpace()).toBeNull();
  });

  it('still renders the overlay when the space cannot be read', async () => {
    getSpaceShell.mockRejectedValue(new Error('database unreachable'));

    expect(await handedSpace()).toBeNull();
  });
});
