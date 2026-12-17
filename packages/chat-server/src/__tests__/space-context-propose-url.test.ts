import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  db: {},
}));
vi.mock('../stream-chat', () => ({ getHyphaChatModel: () => null }));
vi.mock('../tools/read-space-context-source', () => ({
  createReadSpaceContextSourceTool: () => null,
}));
vi.mock('@hypha-platform/core/server', () => ({
  // The app's own URL, as `getAppBaseUrl` reads it.
  getAppBaseUrl: () =>
    (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, ''),
}));

import { spaceContextProposeUrl } from '../matrix-space-context-agent';

describe('spaceContextProposeUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('points at the app, whatever host the reply was asked from', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example');
    const url = spaceContextProposeUrl('my-space', 'mission');
    expect(url).not.toBeNull();
    const parsed = new URL(url as string);
    expect(parsed.origin).toBe('https://app.example');
    expect(parsed.pathname).toMatch(/^\/dho\/my-space\/[^/]+\/create$/);
    expect(parsed.searchParams.get('sections')).toBe('mission');
  });

  it('encodes the Space slug', () => {
    const url = spaceContextProposeUrl('a b', 'mission', 'https://app.example');
    expect(url).toContain('/dho/a%20b/');
  });

  it('no usable app URL: no link', () => {
    expect(spaceContextProposeUrl('s', 'mission', 'not a url')).toBeNull();
  });
});
