// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Which origin the contributor page reads from its URL and hands to the page
 * component, which turns it into the back link (label and target are covered
 * by that component's own tests).
 */

vi.mock('@web/lib/space-shell', () => ({
  getSpaceShellWeb3Id: async () => 1,
}));

vi.mock('@hypha-platform/epics', () => ({
  SpaceTabAccessWrapper: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  SpaceCoreContributorDetail: ({
    spaceSlug,
    personSlug,
    origin,
  }: {
    spaceSlug: string;
    personSlug: string;
    origin?: unknown;
  }) => (
    <div
      data-testid="detail"
      data-space={spaceSlug}
      data-person={personSlug}
      data-origin={JSON.stringify(origin)}
    />
  ),
}));

import CoreContributorDetailPage from '../page';

type Query = { from?: string | string[]; status?: string | string[] };

async function originFor(query?: Query, personSlug = 'ada') {
  const page = await CoreContributorDetailPage({
    params: Promise.resolve({ lang: 'en', id: 'demo', personSlug }),
    ...(query ? { searchParams: Promise.resolve(query) } : {}),
  });
  render(page);
  const detail = screen.getByTestId('detail');
  expect(detail.getAttribute('data-space')).toBe('demo');
  const origin = JSON.parse(detail.getAttribute('data-origin') ?? 'null');
  const person = detail.getAttribute('data-person');
  cleanup();
  return { origin, person };
}

const OVERVIEW = { from: 'overview' };

afterEach(() => cleanup());

describe('Core contributor page origin, from its URL', () => {
  it('is the overview for a direct visit', async () => {
    expect((await originFor()).origin).toEqual(OVERVIEW);
    expect((await originFor({})).origin).toEqual(OVERVIEW);
  });

  it('is the list, on the tab that was open, when the list was the way in', async () => {
    expect((await originFor({ from: 'list' })).origin).toEqual({
      from: 'list',
      status: 'active',
    });
    expect((await originFor({ from: 'list', status: 'past' })).origin).toEqual({
      from: 'list',
      status: 'past',
    });
    expect((await originFor({ from: 'list', status: 'all' })).origin).toEqual({
      from: 'list',
      status: 'all',
    });
  });

  it('is the overview for a `from` it does not know', async () => {
    for (const from of [
      '',
      'overview',
      'LIST',
      'widget',
      'https://example.com',
      '//example.com',
      '/en/dho/other/overview',
    ]) {
      expect((await originFor({ from, status: 'past' })).origin).toEqual(
        OVERVIEW,
      );
    }
  });

  it('is the overview when only a tab is named', async () => {
    expect((await originFor({ status: 'past' })).origin).toEqual(OVERVIEW);
  });

  it('is the list on Active for a tab it does not know', async () => {
    expect(
      (await originFor({ from: 'list', status: 'expired' })).origin,
    ).toEqual({ from: 'list', status: 'active' });
  });

  it('takes the first value when a parameter is repeated', async () => {
    expect(
      (await originFor({ from: ['list', 'nope'], status: ['all', 'past'] }))
        .origin,
    ).toEqual({ from: 'list', status: 'all' });
    expect((await originFor({ from: ['nope', 'list'] })).origin).toEqual(
      OVERVIEW,
    );
  });

  it('still decodes the person from the path, apart from the query', async () => {
    expect(
      (await originFor({ from: 'list', status: 'past' }, 'a%20b')).person,
    ).toBe('a b');
  });
});
