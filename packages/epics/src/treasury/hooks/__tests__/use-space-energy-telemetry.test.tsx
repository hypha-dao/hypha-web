// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  getAccessToken: (): Promise<string | null> => Promise.resolve('token'),
  isLoading: false,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    getAccessToken: auth.getAccessToken,
    isLoading: auth.isLoading,
  }),
}));

import {
  getEnergySevenDaySettled,
  resetEnergySevenDaySettledForTests,
} from '../../../common/energy-seven-day-settled';
import {
  EnergyTelemetryHttpError,
  EnergyTelemetryTimeoutError,
  useSpaceEnergyTelemetry,
} from '../use-space-energy-telemetry';

const payload = (period: string) => ({
  enabled: true,
  configured: true,
  period,
  labels: ['1/10'],
  consumptionKwh: [1],
  consumptionByMeter: [],
  productionBySource: [],
  gridImportKwh: [0],
  gridExportKwh: [0],
  totals: {
    producedKwh: 0,
    consumedKwh: 1,
    netKwh: -1,
    gridImportedKwh: 0,
    gridExportedKwh: 0,
  },
  dataFrom: '2026-10-01T00:00:00.000Z',
  dataTo: '2026-10-29T00:00:00.000Z',
  communityId: 1,
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig
    value={{
      provider: () => new Map(),
      dedupingInterval: 0,
      revalidateOnFocus: false,
    }}
  >
    {children}
  </SWRConfig>
);

type PendingFetch = {
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal;
  resolve: (body: unknown, status?: number) => void;
};

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

let pending: PendingFetch[] = [];

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe('useSpaceEnergyTelemetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pending = [];
    resetEnergySevenDaySettledForTests();
    auth.getAccessToken = () => Promise.resolve('token');
    auth.isLoading = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (url: string, init: RequestInit) =>
          new Promise((resolve, reject) => {
            const signal = init.signal as AbortSignal;
            signal.addEventListener('abort', () => reject(signal.reason));
            pending.push({
              url,
              headers: { ...(init.headers as Record<string, string>) },
              signal,
              resolve: (body, status = 200) =>
                resolve(new Response(JSON.stringify(body), { status })),
            });
          }),
      ),
    );
  });

  afterEach(() => {
    cleanup();
    resetEnergySevenDaySettledForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps loading through a slow Azure aggregate instead of showing placeholders', async () => {
    const { result } = renderHook(
      () =>
        useSpaceEnergyTelemetry('30d', 'slow-space', { refreshInterval: 0 }),
      { wrapper },
    );
    await advance(0);
    expect(pending).toHaveLength(1);
    expect(result.current.isLoading).toBe(true);

    await advance(40_000);
    expect(result.current.isLoading).toBe(true);
    expect(result.current.error).toBeUndefined();
    expect(pending).toHaveLength(1);

    await act(async () => {
      pending[0]!.resolve(payload('30d'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.error).toBeUndefined();
    expect(result.current.data?.period).toBe('30d');
    expect(result.current.isLoading).toBe(false);
  });

  it('does not start a second request while the first aggregate is in flight', async () => {
    const { result } = renderHook(
      () =>
        useSpaceEnergyTelemetry('30d', 'late-retry-space', {
          refreshInterval: 0,
        }),
      { wrapper },
    );
    await advance(40_000);
    expect(result.current.isLoading).toBe(true);
    expect(pending).toHaveLength(1);

    await act(async () => {
      pending[0]!.resolve(payload('30d'));
      await vi.advanceTimersByTimeAsync(0);
    });
    await advance(60_000);
    expect(pending).toHaveLength(1);
    expect(result.current.error).toBeUndefined();
    expect(result.current.data?.period).toBe('30d');
  });

  it('sends the request without a token when Privy stalls', async () => {
    auth.getAccessToken = () => new Promise<string | null>(() => undefined);
    renderHook(() => useSpaceEnergyTelemetry('7d', 'stalled-auth'), {
      wrapper,
    });

    await advance(4_000);
    expect(pending).toHaveLength(0);
    await advance(1_000);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.url).toContain('/stalled-auth/energy/telemetry');
    expect(pending[0]!.headers.Authorization).toBeUndefined();
  });

  it('retries a 401 once with the token that arrives after the stall', async () => {
    const token = deferred<string | null>();
    auth.getAccessToken = () => token.promise;
    const { result } = renderHook(
      () => useSpaceEnergyTelemetry('7d', 'restricted-space'),
      { wrapper },
    );

    await advance(5_000);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.headers.Authorization).toBeUndefined();
    await act(async () => {
      pending[0]!.resolve({ error: 'Unauthorized' }, 401);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(pending).toHaveLength(1);

    await act(async () => {
      token.resolve('late-token');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(pending).toHaveLength(2);
    expect(pending[1]!.headers.Authorization).toBe('Bearer late-token');

    await act(async () => {
      pending[1]!.resolve(payload('7d'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data?.period).toBe('7d');
    expect(result.current.error).toBeUndefined();
    expect(pending).toHaveLength(2);
  });

  it('asks for a token again and retries once when a null-token request gets 401', async () => {
    const tokens: (string | null)[] = [null, 'fresh-token'];
    let tokenCalls = 0;
    auth.getAccessToken = () => Promise.resolve(tokens[tokenCalls++] ?? null);
    const { result } = renderHook(
      () =>
        useSpaceEnergyTelemetry('7d', 'restricted-null-token', {
          refreshInterval: 0,
        }),
      { wrapper },
    );

    await advance(0);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.headers.Authorization).toBeUndefined();
    await act(async () => {
      pending[0]!.resolve({ error: 'Unauthorized' }, 401);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(tokenCalls).toBe(2);
    expect(pending).toHaveLength(2);
    expect(pending[1]!.headers.Authorization).toBe('Bearer fresh-token');

    await act(async () => {
      pending[1]!.resolve(payload('7d'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data?.period).toBe('7d');
    expect(pending).toHaveLength(2);
  });

  it('surfaces the 401 when a second token request still returns null', async () => {
    let tokenCalls = 0;
    auth.getAccessToken = () => {
      tokenCalls++;
      return Promise.resolve(null);
    };
    const { result } = renderHook(
      () =>
        useSpaceEnergyTelemetry('7d', 'restricted-logged-out', {
          refreshInterval: 0,
        }),
      { wrapper },
    );

    await advance(0);
    await act(async () => {
      pending[0]!.resolve({ error: 'Unauthorized' }, 401);
      await vi.advanceTimersByTimeAsync(0);
    });
    await advance(60_000);
    expect(tokenCalls).toBe(2);
    expect(pending).toHaveLength(1);
    expect(result.current.error).toBeInstanceOf(EnergyTelemetryHttpError);
  });

  it('does not refetch when a late token arrives after an anonymous success', async () => {
    const token = deferred<string | null>();
    auth.getAccessToken = () => token.promise;
    const { result } = renderHook(
      () =>
        useSpaceEnergyTelemetry('7d', 'public-space', { refreshInterval: 0 }),
      { wrapper },
    );

    await advance(5_000);
    await act(async () => {
      pending[0]!.resolve(payload('7d'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data?.period).toBe('7d');

    await act(async () => {
      token.resolve('late-token');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(pending).toHaveLength(1);
  });

  it('retries a server error and replaces the error with data', async () => {
    const { result } = renderHook(
      () => useSpaceEnergyTelemetry('7d', 'cold-space'),
      { wrapper },
    );
    await advance(0);
    await act(async () => {
      pending[0]!.resolve({ error: 'Failed' }, 500);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.error).toBeInstanceOf(EnergyTelemetryHttpError);

    await advance(4_999);
    expect(pending).toHaveLength(1);
    await advance(1);
    expect(pending).toHaveLength(2);
    await act(async () => {
      pending[1]!.resolve(payload('7d'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.error).toBeUndefined();
    expect(result.current.data?.period).toBe('7d');
  });

  it('does not retry a forbidden response', async () => {
    const { result } = renderHook(
      () =>
        useSpaceEnergyTelemetry('7d', 'private-space', { refreshInterval: 0 }),
      { wrapper },
    );
    await advance(0);
    await act(async () => {
      pending[0]!.resolve({ error: 'Forbidden' }, 403);
      await vi.advanceTimersByTimeAsync(0);
    });
    await advance(60_000);
    expect(pending).toHaveLength(1);
    expect(result.current.error).toBeInstanceOf(EnergyTelemetryHttpError);
    expect(result.current.retriesExhausted).toBe(true);
    expect(getEnergySevenDaySettled()).toBe(true);
  });

  it('does not exhaust retries on the first retryable 7d error', async () => {
    const { result } = renderHook(
      () => useSpaceEnergyTelemetry('7d', 'first-error-space'),
      { wrapper },
    );
    await advance(0);
    await act(async () => {
      pending[0]!.resolve({ error: 'Failed' }, 500);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.error).toBeInstanceOf(EnergyTelemetryHttpError);
    expect(result.current.retriesExhausted).toBe(false);
    expect(getEnergySevenDaySettled()).toBe(false);
  });

  it('exhausts retries after the last 7d attempt so 30d can start', async () => {
    const { result } = renderHook(
      () =>
        useSpaceEnergyTelemetry('7d', 'give-up-space', { refreshInterval: 0 }),
      { wrapper },
    );
    await advance(0);
    await act(async () => {
      pending[0]!.resolve({ error: 'Failed' }, 500);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.retriesExhausted).toBe(false);

    await advance(5_000);
    await act(async () => {
      pending[1]!.resolve({ error: 'Failed' }, 500);
      await vi.advanceTimersByTimeAsync(0);
    });
    await advance(10_000);
    await act(async () => {
      pending[2]!.resolve({ error: 'Failed' }, 500);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.retriesExhausted).toBe(false);

    await advance(20_000);
    await act(async () => {
      pending[3]!.resolve({ error: 'Failed' }, 500);
      await vi.advanceTimersByTimeAsync(0);
    });
    await advance(60_000);
    expect(pending).toHaveLength(4);
    expect(result.current.error).toBeInstanceOf(EnergyTelemetryHttpError);
    expect(result.current.retriesExhausted).toBe(true);
    expect(getEnergySevenDaySettled()).toBe(true);
  });

  it('hard-aborts a hung request after 85s', async () => {
    const { result } = renderHook(
      () =>
        useSpaceEnergyTelemetry('30d', 'hung-space', { refreshInterval: 0 }),
      { wrapper },
    );
    await advance(0);
    const request = pending[0]!;

    await advance(84_999);
    expect(request.signal.aborted).toBe(false);
    await advance(1);
    expect(request.signal.aborted).toBe(true);
    expect(request.signal.reason).toBeInstanceOf(EnergyTelemetryTimeoutError);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeInstanceOf(EnergyTelemetryTimeoutError);
  });

  it('aborts the request when the period changes or the hook unmounts', async () => {
    const { rerender, unmount } = renderHook(
      ({ period }: { period: '7d' | '30d' }) =>
        useSpaceEnergyTelemetry(period, 'switch-space'),
      { wrapper, initialProps: { period: '30d' } },
    );
    await advance(0);
    const first = pending[0]!;

    rerender({ period: '7d' });
    await advance(0);
    expect(first.signal.aborted).toBe(true);
    const second = pending[1]!;
    expect(second.url).toContain('period=7d');
    expect(second.signal.aborted).toBe(false);

    unmount();
    await advance(0);
    expect(second.signal.aborted).toBe(true);
  });

  it('treats a keepPrevious period as loading until the new window arrives', async () => {
    const { result, rerender } = renderHook(
      ({ period }: { period: '1d' | '7d' }) =>
        useSpaceEnergyTelemetry(period, 'period-switch-space', {
          refreshInterval: 0,
        }),
      { wrapper, initialProps: { period: '1d' } },
    );
    await advance(0);
    await act(async () => {
      pending[0]!.resolve(payload('1d'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data?.period).toBe('1d');
    expect(result.current.isLoading).toBe(false);

    rerender({ period: '7d' });
    await advance(0);
    expect(result.current.data?.period).toBe('1d');
    expect(result.current.isLoading).toBe(true);
    expect(pending[1]!.url).toContain('period=7d');

    await act(async () => {
      pending[1]!.resolve(payload('7d'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data?.period).toBe('7d');
    expect(result.current.isLoading).toBe(false);
  });

  it('appends member wallet and device ids to the telemetry query', async () => {
    renderHook(
      () =>
        useSpaceEnergyTelemetry('30d', 'ponta-do-sol-energy-community', {
          refreshInterval: 0,
          member: '0x1E7333eBEFa2CBd17b06AE2d88008Af914750732',
          deviceIds: [1, 11, 1],
        }),
      { wrapper },
    );
    await advance(0);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.url).toContain(
      '/ponta-do-sol-energy-community/energy/telemetry?period=30d',
    );
    expect(pending[0]!.url).toContain(
      'member=0x1e7333ebefa2cbd17b06ae2d88008af914750732',
    );
    expect(pending[0]!.url).toContain('deviceIds=1%2C11');
  });

  it('does not request while disabled', async () => {
    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useSpaceEnergyTelemetry('7d', 'disabled-space', {
          enabled,
          refreshInterval: 0,
        }),
      { wrapper, initialProps: { enabled: false } },
    );
    await advance(0);
    expect(pending).toHaveLength(0);

    rerender({ enabled: true });
    await advance(0);
    expect(pending).toHaveLength(1);
  });

  it('does not request telemetry while authentication is loading', async () => {
    auth.isLoading = true;
    const { rerender } = renderHook(
      () =>
        useSpaceEnergyTelemetry('7d', 'auth-loading-space', {
          refreshInterval: 0,
        }),
      { wrapper },
    );
    await advance(0);
    expect(pending).toHaveLength(0);

    auth.isLoading = false;
    rerender();
    await advance(0);
    expect(pending).toHaveLength(1);
  });

  it('keeps a shared request alive while another subscriber is mounted', async () => {
    const first = renderHook(
      () => useSpaceEnergyTelemetry('30d', 'shared-space'),
      { wrapper },
    );
    renderHook(() => useSpaceEnergyTelemetry('30d', 'shared-space'), {
      wrapper,
    });
    await advance(0);
    expect(pending).toHaveLength(1);
    const request = pending[0]!;

    first.unmount();
    await advance(0);
    expect(request.signal.aborted).toBe(false);
  });

  it('aborts a shared request after its last subscriber unmounts', async () => {
    const first = renderHook(
      () => useSpaceEnergyTelemetry('30d', 'shared-cancel-space'),
      { wrapper },
    );
    const second = renderHook(
      () => useSpaceEnergyTelemetry('30d', 'shared-cancel-space'),
      { wrapper },
    );
    await advance(0);
    expect(pending).toHaveLength(1);
    const request = pending[0]!;

    first.unmount();
    await advance(0);
    expect(request.signal.aborted).toBe(false);
    second.unmount();
    await advance(0);
    expect(request.signal.aborted).toBe(true);
  });
});
