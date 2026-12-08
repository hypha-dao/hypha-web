/** Why creating a Space was not accepted, shared by the server and the client. */
export const SPACE_IDENTITY_REFUSED = 'SPACE_IDENTITY_REFUSED';
export const SPACE_IDENTITY_CONFLICT = 'SPACE_IDENTITY_CONFLICT';
/** Nothing was decided: the same request can be sent again later. */
export const SPACE_IDENTITY_UNAVAILABLE = 'SPACE_IDENTITY_UNAVAILABLE';

export type SpaceIdentityErrorCode =
  | typeof SPACE_IDENTITY_REFUSED
  | typeof SPACE_IDENTITY_CONFLICT
  | typeof SPACE_IDENTITY_UNAVAILABLE;

const CODES: readonly string[] = [
  SPACE_IDENTITY_REFUSED,
  SPACE_IDENTITY_CONFLICT,
  SPACE_IDENTITY_UNAVAILABLE,
];

export const isSpaceIdentityErrorCode = (
  value: unknown,
): value is SpaceIdentityErrorCode =>
  typeof value === 'string' && CODES.includes(value);

/**
 * What the create action returns when the identity check does not pass. A Server Action
 * loses an error's message and fields in production, so this outcome is returned, not thrown.
 */
export type CreateSpaceActionResult<T> =
  | { ok: true; space: T }
  | { ok: false; code: SpaceIdentityErrorCode; message: string };
