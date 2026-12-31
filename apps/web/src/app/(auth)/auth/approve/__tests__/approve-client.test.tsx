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
  window.localStorage.clear();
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

  it('a lost approve on an operation that expired meanwhile does not offer Approve again', async () => {
    serve({
      approve: () => new Error('offline'),
      status: () => ({ view: view({ status: 'expired' }) }),
    });
    mount();
    await approve();
    expect(screen.queryByText('approve')).toBeNull();
    expect(screen.queryByText('refused.failed')).toBeNull();
    expect(steps).toEqual(['approve', 'status']);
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

  it('sent, and not checked in time: waits for the check, and never says it was not sent', async () => {
    let over: Record<string, unknown> = {
      status: 'unknown',
      error: { code: 'not_checked', message: 'x' },
    };
    serve({ status: () => ({ view: view(over) }) });
    mount(over);
    expect(screen.getByText('state.notChecked')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('state.notChecked')).toBeTruthy();
    expect(screen.queryByText('state.unknown')).toBeNull();
    over = { status: 'confirmed' };
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('state.done')).toBeTruthy();
  });

  it('not checked for longer than the page reads: keeps its own text only', async () => {
    const over = {
      status: 'unknown',
      error: { code: 'not_checked', message: 'x' },
    };
    serve({ status: () => ({ view: view(over) }) });
    mount(over);
    await act(() => vi.advanceTimersByTimeAsync(13 * 60_000));
    expect(screen.getByText('state.notChecked')).toBeTruthy();
    expect(screen.queryByText('lostTrack')).toBeNull();
  });

  // Every state an operation can be read in, and the line the page shows for it.
  it.each([
    ['pending', null, 'details'],
    ['signing', null, 'state.elsewhere'],
    ['submitted', null, 'state.waiting'],
    ['confirmed', null, 'state.done'],
    ['rejected', null, 'state.cancelled'],
    ['expired', null, 'state.expired'],
    ['unknown', 'unknown', 'state.unknown'],
    ['unknown', 'not_checked', 'state.notChecked'],
    ['failed', 'not_reported', 'failure.notReported'],
    ['failed', 'timed_out', 'failure.timedOut'],
    ['failed', 'write_failed', 'failure.writeFailed'],
    ['failed', 'chain_failed', 'failure.chainFailed'],
    ['failed', 'verification_failed', 'failure.verificationFailed'],
    ['failed', 'slug_taken', 'failure.slugTaken'],
    ['failed', 'space_exists', 'failure.spaceExists'],
    ['failed', 'something_new', 'state.failed'],
  ])('shows the text of %s / %s', (status, code, key) => {
    serve({});
    mount({
      status,
      error: code ? { code, message: 'the English of the API' } : null,
    });
    // `details` sits behind the info button.
    if (key === 'details') expect(screen.getByText('approve')).toBeTruthy();
    else expect(screen.getByText(key)).toBeTruthy();
    expect(screen.queryByText('the English of the API')).toBeNull();
  });

  it('a hash Hypha never got is handed over when the page is opened again, nothing sent', async () => {
    serve({
      approve: () => ({ call: {}, signer: 'privy-smart-wallet' }),
      user_operation: () => new Error('offline'),
      status: () => ({ view: view({ status: 'signing' }) }),
    });
    mount();
    await approve();
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(screen.getByText('state.unrecorded')).toBeTruthy();
    cleanup();

    const reported: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { step: string };
        if (body.step === 'user_operation') reported.push(body);
        return new Response(
          JSON.stringify(
            body.step === 'status'
              ? { view: view({ status: 'confirmed' }) }
              : { status: 'submitted' },
          ),
        );
      }),
    );
    mount({ status: 'unknown' });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(reported).toEqual([{ step: 'user_operation', userOpHash: '0xaa' }]);
    expect(screen.getByText('state.waiting')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('state.done')).toBeTruthy();
    expect(wallet.signer!.send).toHaveBeenCalledTimes(1);
    expect(window.localStorage.length).toBe(0);
  });

  it('a slow transaction answer does not replace the end that polling saw', async () => {
    let answer!: (value: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const { step } = JSON.parse(init.body) as { step: string };
        if (step === 'transaction')
          return new Promise<Response>((resolve) => (answer = resolve));
        const body =
          step === 'status'
            ? { view: view({ status: 'confirmed' }) }
            : { call: {}, signer: 'privy-smart-wallet' };
        return new Response(JSON.stringify(body));
      }),
    );
    mount();
    await approve();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('state.done')).toBeTruthy();
    await act(async () => {
      answer(
        new Response(JSON.stringify({ view: view({ status: 'submitted' }) })),
      );
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('state.done')).toBeTruthy();
    expect(screen.queryByText('state.waiting')).toBeNull();
  });

  describe('what the app is told', () => {
    const ORIGIN = 'https://app.example.org';
    const told = () =>
      (
        window.opener as { postMessage: ReturnType<typeof vi.fn> }
      ).postMessage.mock.calls.map(([m]) => (m as { status: string }).status);
    beforeEach(() => {
      window.opener = { postMessage: vi.fn() };
    });
    afterEach(() => {
      window.opener = null;
    });

    it('no submitted after confirmed, when the hash answer is slow', async () => {
      let answer!: (value: Response) => void;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init: { body: string }) => {
          const { step } = JSON.parse(init.body) as { step: string };
          if (step === 'user_operation')
            return new Promise<Response>((resolve) => (answer = resolve));
          const body =
            step === 'status'
              ? { view: view({ status: 'confirmed', appOrigins: [ORIGIN] }) }
              : { call: {}, signer: 'privy-smart-wallet' };
          return new Response(JSON.stringify(body));
        }),
      );
      mount({ appOrigins: [ORIGIN] });
      await approve();
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      await act(async () => {
        answer(new Response(JSON.stringify({ status: 'confirmed' })));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(told()).toEqual(['confirmed']);
      expect(screen.getByText('state.done')).toBeTruthy();
    });

    it('unknown only once the server reads it so', async () => {
      let status = 'signing';
      wallet.signer!.send = async () => {
        throw new Error('rejected');
      };
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      serve({
        approve: () => ({ call: {}, signer: 'privy-smart-wallet' }),
        wallet_error: () => ({ status: 503 }),
        status: () => ({ view: view({ status, appOrigins: [ORIGIN] }) }),
      });
      mount({ appOrigins: [ORIGIN] });
      await approve();
      expect(screen.getByText('state.unknown')).toBeTruthy();
      expect(told()).toEqual([]);
      status = 'unknown';
      await act(() => vi.advanceTimersByTimeAsync(8_000));
      expect(told()).toEqual(['unknown']);
    });

    it('a late hash from another tab moves an unknown operation on', async () => {
      let status = 'unknown';
      serve({
        status: () => ({ view: view({ status, appOrigins: [ORIGIN] }) }),
      });
      mount({ status, appOrigins: [ORIGIN] });
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(screen.getByText('state.unknown')).toBeTruthy();
      status = 'confirmed';
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(screen.getByText('state.done')).toBeTruthy();
      expect(told()).toEqual(['unknown', 'confirmed']);
    });
  });

  it('never says it was sent when the wallet refused and the report failed', async () => {
    wallet.signer!.send = async () => {
      throw new Error('rejected');
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    serve({
      approve: () => ({ call: {}, signer: 'privy-smart-wallet' }),
      wallet_error: () => ({ status: 503 }),
      status: () => ({ view: view({ status: 'signing' }) }),
    });
    mount();
    await approve();
    await act(() => vi.advanceTimersByTimeAsync(13 * 60_000));
    expect(screen.getByText('state.unknown')).toBeTruthy();
    expect(screen.queryByText('lostTrack')).toBeNull();
  });

  it('keeps the lost-track notice when a late answer is still submitted', async () => {
    let landed!: (value: { txHash: string }) => void;
    wallet.signer!.wait = () =>
      new Promise((resolve) => (landed = resolve as typeof landed));
    serve({
      approve: () => ({ call: {}, signer: 'privy-smart-wallet' }),
      status: () => ({ view: view({ status: 'submitted' }) }),
      transaction: () => ({ view: view({ status: 'submitted' }) }),
    });
    mount();
    await approve();
    await act(() => vi.advanceTimersByTimeAsync(13 * 60_000));
    await act(async () => {
      landed({ txHash: '0xbb' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('lostTrack')).toBeTruthy();
  });

  it('a late success clears the lost-track notice', async () => {
    let landed!: (value: { txHash: string }) => void;
    wallet.signer!.wait = () =>
      new Promise((resolve) => (landed = resolve as typeof landed));
    serve({
      approve: () => ({ call: {}, signer: 'privy-smart-wallet' }),
      status: () => ({ view: view({ status: 'submitted' }) }),
      transaction: () => ({ view: view({ status: 'confirmed' }) }),
    });
    mount();
    await approve();
    await act(() => vi.advanceTimersByTimeAsync(13 * 60_000));
    expect(screen.getByText('lostTrack')).toBeTruthy();
    await act(async () => {
      landed({ txHash: '0xbb' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('state.done')).toBeTruthy();
    expect(screen.queryByText('lostTrack')).toBeNull();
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
