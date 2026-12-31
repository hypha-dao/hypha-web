import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  endSpaceSlugTry,
  holdSpaceSlug,
  isSlugHeldHere,
  releaseSpaceSlug,
} from '../space-slug-hold';
import { SpaceSlugTakenError } from '../space-slug-exists';

const answers = (result: string, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify({ result }), { status }));
const free = () => vi.fn(async () => ({ exists: false }));

describe('holding the slug before the wallet signs (#2784)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('holds it as the signed-in person, and asks to release it', async () => {
    const request = answers('held');
    const check = free();
    await expect(
      holdSpaceSlug("ann's-space", 'token', { request, check }),
    ).resolves.toEqual({ release: true });
    expect(request).toHaveBeenCalledWith(
      "/api/v1/spaces/ann's-space/hold",
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer token' },
      }),
    );
    expect(check).not.toHaveBeenCalled();
  });

  it('stops when the slug is taken', async () => {
    await expect(
      holdSpaceSlug('taken', 'token', { request: answers('taken') }),
    ).rejects.toBeInstanceOf(SpaceSlugTakenError);
  });

  it('only checks when the server holds nothing, with nothing to release', async () => {
    const check = free();
    await expect(
      holdSpaceSlug('many', 'token', { request: answers('skipped'), check }),
    ).resolves.toEqual({ release: false });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the request fails', vi.fn(async () => Promise.reject(new Error('off')))],
    ['the server errs', answers('held', 500)],
  ])('checks when %s, and releases in case it held', async (_, request) => {
    const check = free();
    await expect(
      holdSpaceSlug('any', 'token', { request, check }),
    ).resolves.toEqual({ release: true });
    expect(check).toHaveBeenCalledWith(
      '/api/v1/spaces/any/exists',
      expect.objectContaining({ headers: { Authorization: 'Bearer token' } }),
    );
  });

  it('still refuses a taken slug when holding failed', async () => {
    await expect(
      holdSpaceSlug('taken', 'token', {
        request: answers('', 500),
        check: async () => ({ exists: true }),
      }),
    ).rejects.toBeInstanceOf(SpaceSlugTakenError);
  });

  it('gives back a hold its own late request made, and checks again', async () => {
    const request = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') throw new Error('timeout');
      return new Response(null, { status: 204 });
    });
    const check = vi
      .fn()
      .mockResolvedValueOnce({ exists: true })
      .mockResolvedValue({ exists: false });
    await expect(
      holdSpaceSlug('mine-late', 'token', {
        request: request as typeof fetch,
        check,
      }),
    ).resolves.toEqual({ release: true });
    expect(request.mock.calls.map(([, init]) => init?.method)).toEqual([
      'POST',
      'DELETE',
    ]);
    expect(isSlugHeldHere('mine-late')).toBe(true);
    endSpaceSlugTry('mine-late');
  });

  it('keeps this tab from reading its own hold as taken until the try ends', async () => {
    await holdSpaceSlug('tab', 'token', { request: answers('held') });
    expect(isSlugHeldHere('tab')).toBe(true);
    await releaseSpaceSlug('tab', 'token', answers(''));
    expect(isSlugHeldHere('tab')).toBe(false);
    await holdSpaceSlug('tab', 'token', { request: answers('taken') }).catch(
      () => undefined,
    );
    expect(isSlugHeldHere('tab')).toBe(false);
  });

  it('signed out: only checks', async () => {
    const request = answers('held');
    await expect(
      holdSpaceSlug('any', null, { request, check: free() }),
    ).resolves.toEqual({ release: false });
    expect(request).not.toHaveBeenCalled();
  });

  it('releases as the person, and never fails', async () => {
    const request = vi.fn(async () => new Response(null, { status: 204 }));
    await releaseSpaceSlug('mine', 'token', request);
    expect(request).toHaveBeenCalledWith(
      '/api/v1/spaces/mine/hold',
      expect.objectContaining({ method: 'DELETE' }),
    );
    await expect(
      releaseSpaceSlug('mine', 'token', async () => {
        throw new Error('offline');
      }),
    ).resolves.toBe(undefined);
  });
});
