import { useMemo, useRef } from 'react';
import { useAuthentication } from '@hypha-platform/authentication';
import { createRsvpApi, type RsvpApi } from '@hypha-platform/epics/rsvp';
import { tokenOf } from './token-of';

/** The RSVP API as the signed-in account. One per account: what one did is never sent as another. */
export function useRsvpApi(eventSlug: string): {
  accountId: string | null;
  api: RsvpApi;
} {
  const { isAuthenticated, user, getAccessToken } = useAuthentication();
  const accountId = isAuthenticated ? user?.id ?? null : null;
  const token = useRef(getAccessToken);
  token.current = getAccessToken;
  const api = useMemo(
    () =>
      createRsvpApi(eventSlug, async () =>
        tokenOf(accountId, await token.current()),
      ),
    [eventSlug, accountId],
  );
  return { accountId, api };
}
