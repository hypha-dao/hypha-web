import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forgetSharedGets, sharedGet } from '../shared-get';

const URL_A = '/api/v1/spaces/garden/members?page=1&pageSize=100';
const MEMBER = { Authorization: 'Bearer token-of-member' };
const OTHER = { Authorization: 'Bearer token-of-other' };

type Pending = {
  url: string;
  init?: RequestInit;
  resolve: (response: Response) => void;
  reject: (error: unknown) => void;
};

let pending: Pending[];
const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();

beforeEach(() => {
  pending = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    (url, init) =>
      new Promise<Response>((resolve, reject) => {
        pending.push({ url, init, resolve, reject });
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  // Nothing may stay on its way into the next test.
  forgetSharedGets(() => true);
  vi.unstubAllGlobals();
});

describe('sharedGet', () => {
  it('sends one request for the same URL and token asked at the same moment', async () => {
    const first = sharedGet(URL_A, MEMBER);
    const second = sharedGet(URL_A, {
      'Content-Type': 'application/json',
      ...MEMBER,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    pending[0]!.resolve(Response.json({ persons: { data: [{ id: 7 }] } }));
    expect(await first).toEqual({
      kind: 'ok',
      status: 200,
      data: { persons: { data: [{ id: 7 }] } },
      joined: false,
    });
    expect(await second).toEqual({
      kind: 'ok',
      status: 200,
      data: { persons: { data: [{ id: 7 }] } },
      joined: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never shares between a signed-in caller, another one and a visitor', async () => {
    const member = sharedGet(URL_A, MEMBER);
    const other = sharedGet(URL_A, OTHER);
    const visitor = sharedGet(URL_A, {});
    const visitorToo = sharedGet(URL_A);
    // Three requests: the two visitors are the same caller.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const sent = pending.map(
      (request) =>
        (request.init?.headers as Record<string, string>).Authorization,
    );
    expect(sent).toEqual([
      'Bearer token-of-member',
      'Bearer token-of-other',
      undefined,
    ]);

    pending[0]!.resolve(Response.json({ for: 'member-sentinel' }));
    pending[1]!.resolve(Response.json({ for: 'other-sentinel' }));
    pending[2]!.resolve(
      Response.json({ error: 'Authentication required' }, { status: 401 }),
    );

    expect(await member).toMatchObject({ data: { for: 'member-sentinel' } });
    expect(await other).toMatchObject({ data: { for: 'other-sentinel' } });
    const signedOut = await visitor;
    expect(signedOut).toMatchObject({ kind: 'http-error', status: 401 });
    expect(signedOut).not.toHaveProperty('data');
    expect(JSON.stringify(signedOut)).not.toContain('member-sentinel');
    expect(await visitorToo).toMatchObject({
      kind: 'http-error',
      status: 401,
      joined: true,
    });
  });

  it('reads the token whatever the case of the header name', async () => {
    const lower = sharedGet(URL_A, {
      authorization: 'Bearer token-of-member',
    });
    const upper = sharedGet(URL_A, MEMBER);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    pending[0]!.resolve(Response.json({}));
    await Promise.all([lower, upper]);
  });

  it('keeps different URLs apart', async () => {
    const one = sharedGet(URL_A, MEMBER);
    const two = sharedGet(URL_A.replace('page=1', 'page=2'), MEMBER);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    pending[0]!.resolve(Response.json({ page: 1 }));
    pending[1]!.resolve(Response.json({ page: 2 }));
    expect(await one).toMatchObject({ data: { page: 1 } });
    expect(await two).toMatchObject({ data: { page: 2 } });
  });

  it('keeps nothing once the request has settled: the next call asks again', async () => {
    const first = sharedGet(URL_A, MEMBER);
    pending[0]!.resolve(Response.json({ round: 1 }));
    expect(await first).toMatchObject({ data: { round: 1 }, joined: false });

    const second = sharedGet(URL_A, MEMBER);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    pending[1]!.resolve(Response.json({ round: 2 }));
    expect(await second).toMatchObject({ data: { round: 2 }, joined: false });
  });

  it('reports an error status with its body, to everyone who shared it', async () => {
    const first = sharedGet(URL_A, MEMBER);
    const second = sharedGet(URL_A, MEMBER);
    pending[0]!.resolve(
      new Response(' roster unavailable \n', {
        status: 503,
        statusText: 'Service Unavailable',
      }),
    );
    const expected = {
      kind: 'http-error',
      status: 503,
      statusText: 'Service Unavailable',
      errorText: 'roster unavailable',
    };
    expect(await first).toEqual({ ...expected, joined: false });
    expect(await second).toEqual({ ...expected, joined: true });
  });

  it('reports a request that failed, and a body that is not JSON, without rejecting', async () => {
    const offline = new TypeError('offline-sentinel');
    const failed = sharedGet(URL_A, MEMBER);
    pending[0]!.reject(offline);
    const outcome = await failed;
    expect(outcome.kind).toBe('threw');
    expect(outcome.kind === 'threw' && outcome.error).toBe(offline);

    const notJson = sharedGet(URL_A, MEMBER);
    pending[1]!.resolve(new Response('<html>', { status: 200 }));
    expect((await notJson).kind).toBe('threw');
  });

  it('starts a new request after the URL was forgotten, and leaves others alone', async () => {
    const before = sharedGet(URL_A, MEMBER);
    const otherUrl = sharedGet('/api/v1/spaces/garden/energy', MEMBER);
    forgetSharedGets((url) => url.startsWith('/api/v1/spaces/garden/members'));

    const after = sharedGet(URL_A, MEMBER);
    const otherUrlAgain = sharedGet('/api/v1/spaces/garden/energy', MEMBER);
    // before, energy, after: the energy request is still shared.
    expect(fetchMock).toHaveBeenCalledTimes(3);

    pending[0]!.resolve(Response.json({ sent: 'before-the-change' }));
    pending[1]!.resolve(Response.json({ energy: true }));
    pending[2]!.resolve(Response.json({ sent: 'after-the-change' }));

    expect(await before).toMatchObject({ data: { sent: 'before-the-change' } });
    expect(await after).toMatchObject({
      data: { sent: 'after-the-change' },
      joined: false,
    });
    expect(await otherUrlAgain).toMatchObject({ joined: true });
    await otherUrl;

    // The older request settling did not drop the newer one's place.
    const later = sharedGet(URL_A, MEMBER);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    pending[3]!.resolve(Response.json({}));
    await later;
  });

  describe('a kept answer', () => {
    const NOW = new Date('2026-03-01T10:00:00Z');
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('is taken by a later call that accepts it, with the same token only', async () => {
      const first = sharedGet(URL_A, MEMBER, { keepMs: 60_000 });
      pending[0]!.resolve(Response.json({ round: 1 }));
      expect(await first).toMatchObject({ data: { round: 1 }, joined: false });

      vi.setSystemTime(NOW.getTime() + 20_000);
      expect(
        await sharedGet(URL_A, MEMBER, { acceptAgeMs: 60_000 }),
      ).toMatchObject({ kind: 'ok', data: { round: 1 }, joined: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Another caller, and a visitor, ask for themselves.
      const other = sharedGet(URL_A, OTHER, { acceptAgeMs: 60_000 });
      const visitor = sharedGet(URL_A, undefined, { acceptAgeMs: 60_000 });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      pending[1]!.resolve(Response.json({ round: 2 }));
      pending[2]!.resolve(Response.json({ round: 3 }));
      expect(await other).toMatchObject({ data: { round: 2 }, joined: false });
      expect(await visitor).toMatchObject({
        data: { round: 3 },
        joined: false,
      });
    });

    it('is never taken by a call that does not accept one', async () => {
      const first = sharedGet(URL_A, MEMBER, { keepMs: 60_000 });
      pending[0]!.resolve(Response.json({ round: 1 }));
      await first;

      const second = sharedGet(URL_A, MEMBER, { keepMs: 60_000 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      pending[1]!.resolve(Response.json({ round: 2 }));
      expect(await second).toMatchObject({ data: { round: 2 }, joined: false });
    });

    it('is not kept unless the call that fetched it said so', async () => {
      const first = sharedGet(URL_A, MEMBER);
      pending[0]!.resolve(Response.json({ round: 1 }));
      await first;

      const second = sharedGet(URL_A, MEMBER, { acceptAgeMs: 60_000 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      pending[1]!.resolve(Response.json({ round: 2 }));
      expect(await second).toMatchObject({ data: { round: 2 }, joined: false });
    });

    it('is not taken once it is older than the caller accepts or was kept for', async () => {
      const first = sharedGet(URL_A, MEMBER, { keepMs: 30_000 });
      pending[0]!.resolve(Response.json({ round: 1 }));
      await first;

      vi.setSystemTime(NOW.getTime() + 10_001);
      const tooOldForCaller = sharedGet(URL_A, MEMBER, { acceptAgeMs: 10_000 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      pending[1]!.resolve(Response.json({ round: 2 }));
      expect(await tooOldForCaller).toMatchObject({ data: { round: 2 } });

      vi.setSystemTime(NOW.getTime() + 30_000);
      const pastKeep = sharedGet(URL_A, MEMBER, { acceptAgeMs: 600_000 });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      pending[2]!.resolve(Response.json({ round: 3 }));
      expect(await pastKeep).toMatchObject({ data: { round: 3 } });
    });

    it('is never an error answer', async () => {
      const first = sharedGet(URL_A, MEMBER, { keepMs: 60_000 });
      pending[0]!.resolve(new Response('nope', { status: 403 }));
      expect(await first).toMatchObject({ kind: 'http-error', status: 403 });

      const second = sharedGet(URL_A, MEMBER, { acceptAgeMs: 60_000 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      pending[1]!.resolve(Response.json({ round: 2 }));
      expect(await second).toMatchObject({ kind: 'ok', data: { round: 2 } });
    });

    it('is dropped when its URL is forgotten, also while it was on its way', async () => {
      const first = sharedGet(URL_A, MEMBER, { keepMs: 60_000 });
      pending[0]!.resolve(Response.json({ round: 1 }));
      await first;
      forgetSharedGets((url) => url === URL_A);

      const second = sharedGet(URL_A, MEMBER, {
        keepMs: 60_000,
        acceptAgeMs: 60_000,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      // The roster changes while this one is on its way.
      forgetSharedGets((url) => url === URL_A);
      pending[1]!.resolve(Response.json({ round: 2 }));
      expect(await second).toMatchObject({ data: { round: 2 }, joined: false });

      const third = sharedGet(URL_A, MEMBER, { acceptAgeMs: 60_000 });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      pending[2]!.resolve(Response.json({ round: 3 }));
      expect(await third).toMatchObject({ data: { round: 3 }, joined: false });
    });
  });
});
