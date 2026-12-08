import {
  type CreateSpaceActionResult,
  type SpaceIdentityErrorCode,
  SPACE_IDENTITY_UNAVAILABLE,
  isSpaceIdentityErrorCode,
} from '../../space-identity-codes';

/** Creating the Space row failed; `code` says why when the server gave one. */
export class SpaceCreateError extends Error {
  readonly code?: SpaceIdentityErrorCode;

  constructor(message: string, code?: SpaceIdentityErrorCode) {
    super(message);
    this.name = 'SpaceCreateError';
    this.code = code;
  }
}

export const isRetryableSpaceCreateError = (error: unknown): boolean =>
  error instanceof SpaceCreateError &&
  error.code === SPACE_IDENTITY_UNAVAILABLE;

export function unwrapCreateSpaceResult<T>(
  result: CreateSpaceActionResult<T>,
): T {
  if (result.ok) return result.space;
  throw new SpaceCreateError(result.message, result.code);
}

/** The error a failed `POST /api/v1/spaces/create` response stands for. */
export async function spaceCreateErrorFromResponse(
  response: Response,
): Promise<SpaceCreateError> {
  const body = (await response.json().catch(() => null)) as {
    error?: unknown;
    code?: unknown;
  } | null;
  const message =
    typeof body?.error === 'string'
      ? body.error
      : `Failed to create space (${response.status})`;
  return new SpaceCreateError(
    message,
    isSpaceIdentityErrorCode(body?.code) ? body.code : undefined,
  );
}

/** Waits before each new attempt: about 10 seconds in all. */
export const SPACE_ROW_RETRY_DELAYS_MS = [1500, 3000, 5000] as const;

const sleepFor = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sends the Space row write again while the server answers that the on-chain id cannot be
 * checked yet (its chain node may be behind). Any other failure, and the last attempt's, is
 * thrown as it is. Only the row write repeats: the on-chain Space is never created again.
 */
export async function writeSpaceRowWithRetry<T>(
  write: () => Promise<T>,
  {
    delaysMs = SPACE_ROW_RETRY_DELAYS_MS,
    sleep = sleepFor,
  }: {
    delaysMs?: readonly number[];
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await write();
    } catch (error) {
      const delay = delaysMs[attempt];
      if (!isRetryableSpaceCreateError(error) || delay === undefined) {
        throw error;
      }
      await sleep(delay);
    }
  }
}
