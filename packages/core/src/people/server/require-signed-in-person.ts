import 'server-only';

import { verifyPrivyAuthToken } from '../../common/server/verify-privy-auth-token';
import type { DatabaseInstance } from '../../common/server/types';
import type { Person } from '../types';
import { findPersonBySub } from './queries';

export type SignedInPersonFailureReason = 'no_session' | 'no_profile';

export const SIGNED_IN_PERSON_REQUIRED_MESSAGE = 'Sign in to continue.';

/**
 * Thrown when a caller has no verified session or no Hypha profile. The message is the same
 * for both so callers cannot tell them apart; `reason` is for server logs and tests.
 */
export class SignedInPersonRequiredError extends Error {
  readonly reason: SignedInPersonFailureReason;

  constructor(reason: SignedInPersonFailureReason) {
    super(SIGNED_IN_PERSON_REQUIRED_MESSAGE);
    this.name = 'SignedInPersonRequiredError';
    this.reason = reason;
  }
}

/**
 * The signed-in person behind a Privy access token, looked up on `db`: the same database the
 * caller then writes to, so the person id always belongs to that database.
 *
 * One verifier and no fallback: the token must pass Privy verification (signature, issuer,
 * audience, expiry), and missing Privy configuration rejects instead of trying another path.
 * Call it first, before any read or write.
 */
export async function requireSignedInPerson(
  authToken: string | null | undefined,
  { db }: { db: DatabaseInstance },
): Promise<Person> {
  const token = authToken?.trim();
  if (!token) {
    throw new SignedInPersonRequiredError('no_session');
  }

  const verified = await verifyPrivyAuthToken(token);
  if (!verified.ok) {
    throw new SignedInPersonRequiredError('no_session');
  }

  const person = await findPersonBySub({ sub: verified.userId }, { db });
  if (!person?.id) {
    throw new SignedInPersonRequiredError('no_profile');
  }

  return person;
}
