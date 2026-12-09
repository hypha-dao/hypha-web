import type { ClientProfileStatus } from './constants';
import type { Tx } from './context';

/**
 * The one place that moves a client between `active`, `suspended` and `revoked`: the profile
 * (the platform's record) and the authorization-server row (what the library enforces) change
 * together, in the caller's transaction. Every command that changes a client's state uses it
 * (`client suspend`, `reactivate`, `revoke`, a channel's cascade revoke).
 *
 * - `active`: profile `active`, AS client enabled.
 * - `suspended`: profile `suspended`, AS client `disabled` (the library refuses a disabled client
 *   at authorize and at every token and refresh request). Grants, consents and refresh tokens are
 *   kept, so `active` again restores the connection without people reconnecting.
 * - `revoked`: as suspended, plus the client's refresh and access token rows are deleted and its
 *   channel grants revoked; final.
 *   Access tokens already issued stay valid until they expire (10 minutes at most).
 *
 * Which transitions are allowed is the commands' rule, not this function's.
 */
export async function setClientState(
  tx: Tx,
  clientId: string,
  to: Extract<ClientProfileStatus, 'active' | 'suspended' | 'revoked'>,
): Promise<void> {
  await tx.query(
    `update client_profiles
        set status = $2, revoked_at = case when $2 = 'revoked' then coalesce(revoked_at, now()) else null end, updated_at = now()
      where client_id = $1`,
    [clientId, to],
  );
  await tx.query(
    `update as_oauth_client set disabled = $2, "updatedAt" = now() where "clientId" = $1`,
    [clientId, to !== 'active'],
  );
  if (to === 'revoked') {
    // Its channel grants end with it, on every channel (as migration 0115 marks a revoked
    // client's grant). Links, consents and space grants stay: the client is disabled for good.
    // Grant rows before token rows, the order `grant revoke` locks them in, so the two never
    // deadlock.
    await tx.query(
      `update channel_client_grants
          set status = 'revoked', revoked_at = coalesce(revoked_at, now()), updated_at = now()
        where client_id = $1 and status <> 'revoked'`,
      [clientId],
    );
    // Access tokens reference their refresh token; both are keyed by client.
    await tx.query(`delete from as_oauth_access_token where "clientId" = $1`, [
      clientId,
    ]);
    await tx.query(`delete from as_oauth_refresh_token where "clientId" = $1`, [
      clientId,
    ]);
  }
}
