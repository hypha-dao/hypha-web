// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  isLoading: false,
  openLoginModal: vi.fn(),
  getAccessToken: vi.fn(),
}));
const wallet = vi.hoisted(() => ({
  signer: null as null | {
    kind: string;
    send: () => Promise<unknown>;
    wait: () => Promise<unknown>;
  },
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => auth,
}));
vi.mock('../_lib/privy-signer', () => ({
  usePrivySmartWalletSigner: () => wallet.signer,
}));
vi.mock('next-intl', () => {
  // One function per namespace, as stable as the real one.
  const made = new Map<string, (key: string) => string>();
  return {
    useTranslations: (ns: string) => {
      if (!made.has(ns)) made.set(ns, (key: string) => key);
      return made.get(ns)!;
    },
  };
});
vi.mock('../../_lib/frame', () => ({
  AuthFrame: ({ children }: { children: React.ReactNode }) => children,
  AuthCard: ({ children }: { children: React.ReactNode }) => children,
  AuthTitle: ({ children }: { children: React.ReactNode }) => children,
}));

import { ApproveClient, type ApproveView } from '../_lib/approve-client';

const view = (over: Record<string, unknown> = {}) =>
  ({
    operationId: 'op_01jfz5k2m3n4p5q6r7s8t9v0wx',
    channelSlug: 'argonauts',
    appName: 'Argonauts',
    appOrigins: [],
    status: 'pending',
    input: {
      title: 'Tidepool',
      description: 'A place',
      slug: 'tidepool',
      sandbox: true,
      joinMethod: 2,
      access: 2,
      discoverability: 3,
    },
    summary: { operation: 'space.create', fields: [] },
    expiresAt: null,
    appAllowed: true,
    signer: 'privy-smart-wallet',
    walletUnavailable: false,
    result: null,
    error: null,
    ...over,
  } as unknown as ApproveView);

/** Answers each step by name; an Error is a lost request. */
const steps: string[] = [];
const serve = (answers: Record<string, () => unknown>) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: { body: string }) => {
      const { step } = JSON.parse(init.body) as { step: string };
      steps.push(step);
      const answer = answers[step]?.();
      if (answer instanceof Error) throw answer;
      const { status = 200, ...body } = (answer ?? {}) as { status?: number };
      return new Response(JSON.stringify(body), { status });
    }),
  );
const mount = (over: Record<string, unknown> = {}) =>
  render(<ApproveClient view={view(over)} personName="Alice" />);
const approve = async () => {
  await act(async () => {
    fireEvent.click(screen.getByText('approve'));
    await vi.advanceTimersByTimeAsync(0);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  steps.length = 0;
  auth.isAuthenticated = true;
  auth.openLoginModal.mockReset();
  auth.getAccessToken.mockReset().mockResolvedValue('token');
  wallet.signer = {
    kind: 'privy-smart-wallet',
    send: vi.fn(async () => ({ kind: 'user_operation', hash: '0xaa' })),
    wait: vi.fn(async () => ({ txHash: '0xbb' })),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the approval page', () => {
  it('signed out of the wallet: Approve opens the sign-in, though no signer is ready', async () => {
    auth.isAuthenticated = false;
    wallet.signer = null;
    serve({});
    mount();
    expect((screen.getByText('approve') as HTMLButtonElement).disabled).toBe(
      false,
    );
    await approve();
    expect(auth.openLoginModal).toHaveBeenCalledTimes(1);
    expect(steps).toEqual([]);
  });

  it('no wallet credential: says so and stays on review, nothing sent', async () => {
    auth.getAccessToken.mockResolvedValue(null);
    serve({});
    mount();
    await approve();
    expect(screen.getByText('refused.signedOut')).toBeTruthy();
    expect(screen.getByText('approve')).toBeTruthy();
    expect(steps).toEqual([]);
  });

  it('a lost approve that was not claimed can be tried again', async () => {
    serve({
      approve: () => new Error('offline'),
      status: () => ({ view: view() }),
    });
    mount();
    await approve();
    expect(screen.getByText('refused.failed')).toBeTruthy();
    expect(screen.queryByText('lostTrack')).toBeNull();
    expect(screen.getByText('approve')).toBeTruthy();
    expect(wallet.signer!.send).not.toHaveBeenCalled();
  });

  it('a lost approve that was claimed is closed, and the wallet is never asked', async () => {
    serve({
      approve: () => new Error('offline'),
      status: () => ({ view: view({ status: 'signing' }) }),
    });
    mount();
    await approve();
    expect(steps).toEqual(['approve', 'status', 'wallet_error']);
    expect(screen.getByText('state.unknown')).toBeTruthy();
    expect(wallet.signer!.send).not.toHaveBeenCalled();
  });

  it('the server behind the chain: keeps reading until it is confirmed', async () => {
    let status = 'submitted';
    serve({
      approve: () => ({ call: {}, signer: 'privy-smart-wallet' }),
      user_operation: () => ({ status: 'submitted' }),
      transaction: () => ({ view: view({ status }) }),
      status: () => ({ view: view({ status }) }),
    });
    mount();
    await approve();
    expect(screen.getByText('state.waiting')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('state.waiting')).toBeTruthy();
    status = 'confirmed';
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('state.done')).toBeTruthy();
    const asked = steps.length;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(steps).toHaveLength(asked);
  });

  it('opened while it is signed elsewhere: says that, then follows it', async () => {
    let status = 'signing';
    serve({ status: () => ({ view: view({ status }) }) });
    mount({ status });
    expect(screen.getByText('state.elsewhere')).toBeTruthy();
    status = 'submitted';
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('state.waiting')).toBeTruthy();
    status = 'confirmed';
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('state.done')).toBeTruthy();
  });

  it('stops reading after its limit and says it lost track', async () => {
    serve({ status: () => ({ view: view({ status: 'submitted' }) }) });
    mount({ status: 'submitted' });
    await act(() => vi.advanceTimersByTimeAsync(13 * 60_000));
    expect(screen.getByText('lostTrack')).toBeTruthy();
    const asked = steps.length;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(steps).toHaveLength(asked);
  });

  it('another account in the wallet: offers to switch, and comes back here', async () => {
    serve({ approve: () => ({ status: 403, code: 'signer_mismatch' }) });
    mount();
    await approve();
    const link = screen.getByText('useDifferentAccount') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(
      '/auth/login?next=%2Fauth%2Fapprove%2Fargonauts%2Fop_01jfz5k2m3n4p5q6r7s8t9v0wx&switch=1',
    );
  });
});
