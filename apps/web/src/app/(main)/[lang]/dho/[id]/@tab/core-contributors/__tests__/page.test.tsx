// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Which tab the list page opens on, from its URL. The widget's See more link
 * relies on the page opening Active when the URL names no status.
 */

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock('@web/lib/space-shell', () => ({
  getSpaceShell: async () => ({ web3SpaceId: 1 }),
}));

vi.mock('@hypha-platform/epics', () => ({
  SpaceTabAccessWrapper: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  SpaceCoreContributorsSection: ({
    spaceSlug,
    lang,
    status,
  }: {
    spaceSlug: string;
    lang: string;
    status: string;
  }) => (
    <div
      data-testid="section"
      data-space={spaceSlug}
      data-lang={lang}
      data-status={status}
    />
  ),
}));

import CoreContributorsTabPage from '../page';

async function openedTab(status?: string | string[]) {
  const page = await CoreContributorsTabPage({
    params: Promise.resolve({ lang: 'en', id: 'demo' }),
    searchParams: Promise.resolve(status === undefined ? {} : { status }),
  });
  render(page);
  const section = screen.getByTestId('section');
  expect(section.getAttribute('data-space')).toBe('demo');
  expect(section.getAttribute('data-lang')).toBe('en');
  const opened = section.getAttribute('data-status');
  cleanup();
  return opened;
}

afterEach(() => cleanup());

describe('Core contributors page tab', () => {
  it('opens Active when the URL names no status', async () => {
    expect(await openedTab()).toBe('active');
  });

  it('opens the tab the URL names', async () => {
    expect(await openedTab('active')).toBe('active');
    expect(await openedTab('past')).toBe('past');
    expect(await openedTab('all')).toBe('all');
  });

  it('opens Active for a status it does not know', async () => {
    expect(await openedTab('')).toBe('active');
    expect(await openedTab('expired')).toBe('active');
    expect(await openedTab('ALL')).toBe('active');
  });

  it('takes the first value when the status is repeated', async () => {
    expect(await openedTab(['past', 'all'])).toBe('past');
    expect(await openedTab(['nope', 'all'])).toBe('active');
  });
});
