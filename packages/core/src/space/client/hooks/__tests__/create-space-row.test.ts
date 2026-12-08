import { describe, expect, it, vi } from 'vitest';
import {
  SpaceCreateError,
  spaceCreateErrorFromResponse,
  unwrapCreateSpaceResult,
  writeSpaceRowWithRetry,
} from '../create-space-row';

const unavailable = () =>
  new SpaceCreateError('later', 'SPACE_IDENTITY_UNAVAILABLE');
const noWait = { delaysMs: [10, 20, 30], sleep: vi.fn(async () => {}) };

describe('writeSpaceRowWithRetry', () => {
  it('returns the row from the first attempt that succeeds', async () => {
    const write = vi
      .fn()
      .mockRejectedValueOnce(unavailable())
      .mockRejectedValueOnce(unavailable())
      .mockResolvedValue({ id: 1 });
    const sleep = vi.fn(async () => {});
    await expect(
      writeSpaceRowWithRetry(write, { delaysMs: [10, 20, 30], sleep }),
    ).resolves.toEqual({ id: 1 });
    expect(write).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[10], [20]]);
  });

  it('stops after the last delay and throws the retryable error', async () => {
    const write = vi.fn().mockRejectedValue(unavailable());
    await expect(writeSpaceRowWithRetry(write, noWait)).rejects.toMatchObject({
      code: 'SPACE_IDENTITY_UNAVAILABLE',
    });
    expect(write).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['a refusal', new SpaceCreateError('no', 'SPACE_IDENTITY_REFUSED')],
    ['a conflict', new SpaceCreateError('used', 'SPACE_IDENTITY_CONFLICT')],
    ['an error without a code', new SpaceCreateError('failed')],
    ['any other error', new Error('network')],
  ])('does not send the write again after %s', async (_name, error) => {
    const write = vi.fn().mockRejectedValue(error);
    await expect(writeSpaceRowWithRetry(write, noWait)).rejects.toBe(error);
    expect(write).toHaveBeenCalledTimes(1);
  });
});

describe('unwrapCreateSpaceResult', () => {
  it('returns the created space', () => {
    expect(unwrapCreateSpaceResult({ ok: true, space: { id: 2 } })).toEqual({
      id: 2,
    });
  });

  it('throws the outcome as an error with its code', () => {
    expect(() =>
      unwrapCreateSpaceResult({
        ok: false,
        code: 'SPACE_IDENTITY_CONFLICT',
        message: 'used',
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'SPACE_IDENTITY_CONFLICT',
        message: 'used',
      }),
    );
  });
});

describe('spaceCreateErrorFromResponse', () => {
  it('keeps a known code and the message', async () => {
    const error = await spaceCreateErrorFromResponse(
      new Response(
        JSON.stringify({ error: 'later', code: 'SPACE_IDENTITY_UNAVAILABLE' }),
        { status: 503 },
      ),
    );
    expect(error).toMatchObject({
      code: 'SPACE_IDENTITY_UNAVAILABLE',
      message: 'later',
    });
  });

  it('drops an unknown code and falls back to the status', async () => {
    const error = await spaceCreateErrorFromResponse(
      new Response(JSON.stringify({ code: 'OTHER' }), { status: 500 }),
    );
    expect(error.code).toBeUndefined();
    expect(error.message).toBe('Failed to create space (500)');
  });
});
