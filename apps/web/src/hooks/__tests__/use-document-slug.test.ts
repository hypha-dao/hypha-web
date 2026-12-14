import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDocumentSlug } from '../use-document-slug';

const useParams = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useParams }));

describe('useDocumentSlug', () => {
  beforeEach(() => useParams.mockReset());

  // `useParams` hands the segment over as it is in the URL. Everything that
  // looks a proposal up by slug needs the slug as it is stored.
  it.each([
    ['delivery-report%3A-cohort-3-1a2b', 'delivery-report:-cohort-3-1a2b'],
    ['growth-%2Bpilot-1a2b', 'growth-+pilot-1a2b'],
    ['call-%40the-hub-1a2b', 'call-@the-hub-1a2b'],
    ['the-%22north%22-plan-1a2b', 'the-"north"-plan-1a2b'],
    ['august-contribution-1a2b', 'august-contribution-1a2b'],
  ])('reads %s as the stored slug', (segment, slug) => {
    useParams.mockReturnValue({ documentSlug: segment });

    expect(useDocumentSlug()).toBe(slug);
  });

  it('keeps a malformed segment as it is', () => {
    useParams.mockReturnValue({ documentSlug: 'broken-%E0%A4%A' });

    expect(useDocumentSlug()).toBe('broken-%E0%A4%A');
  });
});
