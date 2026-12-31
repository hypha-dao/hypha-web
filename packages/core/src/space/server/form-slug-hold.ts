import 'server-only';

import { randomUUID } from 'node:crypto';
import {
  FORM_HOLD_PREFIX,
  releaseFormHold,
  reserveFormSlug,
} from '../../data-access/space-index';
import { connectionFor } from '../../data-access/connection';
import { verifyPrivyAuthToken } from '../../common/server/verify-privy-auth-token';
import {
  SignedInPersonRequiredError,
  requireSignedInPerson,
} from '../../people/server/require-signed-in-person';
import { SLUG_HOLD_MS, SLUG_RETRY_MS } from '../../app-operations/status';

/** At most this many names held at once for one person, as for an app's open operations. */
export const MAX_FORM_HOLDS = 5;
const MAX_SLUG_LENGTH = 200;

/** `skipped`: nothing was held, and the caller checks the name instead, as before holds. */
export type FormSlugHold = 'held' | 'taken' | 'skipped';

/**
 * The Hypha create form holds a Space's link name before it asks the wallet to sign, in the same
 * index and for the same times as an app operation: nobody else gets it while the Space is created,
 * and the same person may take it again after an hour. `sub` is the signed-in person's.
 */
export async function holdSlugForForm(
  slug: string,
  { sub, now = new Date() }: { sub: string; now?: Date },
): Promise<FormSlugHold> {
  if (!slug || slug.length > MAX_SLUG_LENGTH) return 'skipped';
  return reserveFormSlug(slug, sub, {
    now,
    until: {
      retryFrom: new Date(now.getTime() + SLUG_RETRY_MS),
      expiresAt: new Date(now.getTime() + SLUG_HOLD_MS),
    },
    max: MAX_FORM_HOLDS,
    operationId: `${FORM_HOLD_PREFIX}${randomUUID()}`,
  });
}

/** The signed-in person's account id, for someone with a Hypha profile; null otherwise. */
export async function findFormHoldSub(
  authToken: string,
): Promise<string | null> {
  const db = connectionFor({ actor: { kind: 'service', name: 'space-index' } });
  try {
    await requireSignedInPerson(authToken, { db });
  } catch (error) {
    if (error instanceof SignedInPersonRequiredError) return null;
    throw error;
  }
  const verified = await verifyPrivyAuthToken(authToken.trim());
  return verified.ok ? verified.userId : null;
}

/** The try ended without a saved Space: the name is free again. */
export function releaseSlugForForm(slug: string, sub: string): Promise<void> {
  return releaseFormHold(slug, sub);
}
