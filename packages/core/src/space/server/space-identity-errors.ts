import {
  SPACE_IDENTITY_CONFLICT,
  SPACE_IDENTITY_REFUSED,
  SPACE_IDENTITY_UNAVAILABLE,
} from '../space-identity-codes';

export type SpaceIdentityRefusalReason =
  | 'executor_mismatch'
  | 'no_caller_wallet'
  | 'not_creator';

/** The id or address does not match the chain. Retrying the same input will not help. */
export class SpaceIdentityRefusedError extends Error {
  readonly code = SPACE_IDENTITY_REFUSED;
  readonly reason: SpaceIdentityRefusalReason;

  constructor(reason: SpaceIdentityRefusalReason) {
    super('The on-chain id and address could not be verified for this Space.');
    this.name = 'SpaceIdentityRefusedError';
    this.reason = reason;
  }
}

/** Another Space already uses this id or address. */
export class SpaceIdentityConflictError extends Error {
  readonly code = SPACE_IDENTITY_CONFLICT;

  constructor() {
    super('A Space with this on-chain id or address already exists.');
    this.name = 'SpaceIdentityConflictError';
  }
}

/** The chain or the wallet lookup could not be reached. Nothing was decided: retry later. */
export class SpaceIdentityUnavailableError extends Error {
  readonly code = SPACE_IDENTITY_UNAVAILABLE;

  constructor() {
    super('The on-chain id and address could not be checked right now.');
    this.name = 'SpaceIdentityUnavailableError';
  }
}

export const isSpaceIdentityRefusedError = (
  error: unknown,
): error is SpaceIdentityRefusedError =>
  error instanceof SpaceIdentityRefusedError;

export const isSpaceIdentityConflictError = (
  error: unknown,
): error is SpaceIdentityConflictError =>
  error instanceof SpaceIdentityConflictError;

export const isSpaceIdentityUnavailableError = (
  error: unknown,
): error is SpaceIdentityUnavailableError =>
  error instanceof SpaceIdentityUnavailableError;
