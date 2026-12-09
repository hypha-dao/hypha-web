// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let pathname = '/en/energy';
const replace = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ replace }),
}));
vi.mock('../white-label-provider', () => ({
  useWhiteLabel: () => ({
    mode: 'host',
    spaceSlug: 's',
    lang: 'en',
    tabs: ['energy', 'calendar'],
  }),
}));
// Energy is not served by this Space; the answer has loaded.
vi.mock('../use-tab-availability', () => ({
  useTabAvailability: () => ({
    available: {
      energy: false,
      coherence: false,
      pipeline: false,
      memory: false,
    },
    settled: { energy: true, pipeline: true },
  }),
}));

import { WhiteLabelTabLandingGuard } from '../tab-landing-guard';

const guard = () => (
  <WhiteLabelTabLandingGuard
    spaceSlug="s"
    coherenceEnabled={false}
    memoryEnabled={false}
  />
);

describe('WhiteLabelTabLandingGuard: the marked landing', () => {
  beforeEach(() => {
    replace.mockClear();
    pathname = '/en/energy';
    window.history.replaceState(null, '', '/en/energy#wl-landing');
  });
  afterEach(cleanup);

  it('falls back from the marked landing path and removes the mark', () => {
    render(guard());
    expect(replace).toHaveBeenCalledWith('/en/calendar');
    expect(window.location.hash).toBe('');
  });

  it('does not redirect an explicit visit to that path after leaving and returning', () => {
    const { rerender } = render(guard());
    replace.mockClear();

    pathname = '/en/calendar';
    window.history.replaceState(null, '', '/en/calendar');
    rerender(guard());

    pathname = '/en/energy';
    window.history.replaceState(null, '', '/en/energy');
    act(() => rerender(guard()));

    expect(replace).not.toHaveBeenCalled();
  });
});
