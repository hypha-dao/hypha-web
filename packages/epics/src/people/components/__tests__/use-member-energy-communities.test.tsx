// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({ jwt: 'token' }),
}));

import { MEMBER_ENERGY_MEMBERSHIP_SWR } from '@hypha-platform/core/energy-home';
import { useMemberEnergyCommunities } from '../member-home-energy-panel';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig
    value={{
      provider: () => new Map(),
      dedupingInterval: 0,
    }}
  >
    {children}
  </SWRConfig>
);

describe('useMemberEnergyCommunities', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const includeTelemetry = !String(url).includes(
          'includeTelemetry=false',
        );
        return new Response(
          JSON.stringify({
            communities: includeTelemetry
              ? [
                  {
                    spaceSlug: 'ponta',
                    spaceTitle: 'Ponta do Sol',
                    youUsedKwh: 1,
                    youMadeKwh: 0,
                    communityUsedKwh: 4,
                    communityMadeKwh: 0,
                    oweThisMonth: '0.10',
                    oweLastMonth: '0.30',
                    settleAmount: '0.00',
                    treasuryAddress: null,
                    bank: null,
                  },
                ]
              : [
                  {
                    spaceSlug: 'ponta',
                    spaceTitle: 'Ponta do Sol',
                    youUsedKwh: null,
                    youMadeKwh: null,
                    communityUsedKwh: null,
                    communityMadeKwh: null,
                    oweThisMonth: null,
                    oweLastMonth: null,
                    settleAmount: null,
                    treasuryAddress: null,
                    bank: null,
                  },
                ],
          }),
          { status: 200 },
        );
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('loads full telemetry without a 60s poll', async () => {
    const { result } = renderHook(() => useMemberEnergyCommunities('alice'), {
      wrapper,
    });
    await waitFor(() => {
      expect(result.current.communities[0]?.youUsedKwh).toBe(1);
    });
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/people/alice/energy/home',
      expect.objectContaining({
        headers: { Authorization: 'Bearer token' },
      }),
    );
  });

  it('uses the membership-only path for the app-wide energy tab', async () => {
    const { result } = renderHook(
      () => useMemberEnergyCommunities('alice', MEMBER_ENERGY_MEMBERSHIP_SWR),
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.communities[0]?.youUsedKwh).toBeNull();
    });
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/people/alice/energy/home?includeTelemetry=false',
      expect.objectContaining({
        headers: { Authorization: 'Bearer token' },
      }),
    );
    expect(MEMBER_ENERGY_MEMBERSHIP_SWR.refreshInterval).toBe(0);
    expect(MEMBER_ENERGY_MEMBERSHIP_SWR.revalidateOnFocus).toBe(false);
    expect(MEMBER_ENERGY_MEMBERSHIP_SWR.includeTelemetry).toBe(false);
  });
});
