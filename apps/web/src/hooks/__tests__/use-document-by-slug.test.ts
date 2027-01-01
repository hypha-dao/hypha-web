import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDocumentBySlug } from '../use-document-by-slug';

const useSWR = vi.hoisted(() =>
  vi.fn((_key: string[]) => ({ data: undefined, isLoading: false })),
);
vi.mock('swr', () => ({ default: useSWR, mutate: vi.fn() }));
vi.mock('@hypha-platform/core/client', () => ({
  fetchJson: vi.fn(),
  POLL: { ACTIVE: 0 },
}));

describe('useDocumentBySlug', () => {
  beforeEach(() => {
    useSWR.mockClear();
  });

  // The slug is one path segment, whatever characters it has.
  it('escapes the slug in the request path', () => {
    function Probe() {
      useDocumentBySlug('why?-part-#1/2-100%');
      return null;
    }

    renderToStaticMarkup(createElement(Probe));

    expect(useSWR.mock.calls[0]?.[0]).toEqual([
      '/api/v1/documents/why%3F-part-%231%2F2-100%25',
    ]);
  });

  // `/documents/<slug>/` is answered with a redirect to the bare path first.
  it('asks for the path the route serves, with no trailing slash', () => {
    function Probe() {
      useDocumentBySlug('ratify-compass:-mission-88057f30');
      return null;
    }

    renderToStaticMarkup(createElement(Probe));

    expect(useSWR.mock.calls[0]?.[0]).toEqual([
      '/api/v1/documents/ratify-compass%3A-mission-88057f30',
    ]);
  });
});
