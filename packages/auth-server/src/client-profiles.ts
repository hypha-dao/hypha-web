import { clientNameClaim } from './client-name';

/**
 * The platform's profile of an authorization-server client (`client_profiles`, #2781): which
 * channel it belongs to and what kind of client it is. The AS owns the client row; this module is
 * the AS-side writer of the profile for clients the library creates itself (metadata documents
 * and dynamic registration). Each such client is an AI host on the Hypha channel (`mcp_host`).
 *
 * Writes never replace a profile that exists: an operator may have reclassified the client.
 * Only these files write `client_profiles` (guarded by `client-profiles-guard.test.ts`).
 */

/** The Hypha channel: the fixed id migration 0108 creates in every environment. */
export const HYPHA_CHANNEL_ID = '8bab779e-6b85-41e9-b62b-b39bfcebebc5';
export const DEFAULT_PROFILE_KIND = 'mcp_host';
/** The `client_profiles` display name CHECK: 1-120 characters after trimming. */
const DISPLAY_NAME_MAX = 120;

/** The name shown for a client: its own name, else its client id; always within the CHECK. */
export function profileDisplayName(name: unknown, clientId: string): string {
  const own = clientNameClaim(name);
  if (own) return own;
  return Array.from(clientId.trim()).slice(0, DISPLAY_NAME_MAX).join('');
}

/** The one thing the writer needs from a pool or a transaction. */
export type ProfileDb = {
  query(text: string, values?: unknown[]): Promise<{ rowCount: number | null }>;
};

/** Gives a client the default profile unless it has one. Returns true when a row was written. */
export async function ensureDefaultClientProfile(
  pool: ProfileDb,
  client: { clientId: string; name?: string | null },
): Promise<boolean> {
  const { rowCount } = await pool.query(
    `insert into client_profiles (client_id, channel_id, kind, display_name, status)
     values ($1, $2::uuid, $3, $4, 'active')
     on conflict (client_id) do nothing`,
    [
      client.clientId,
      HYPHA_CHANNEL_ID,
      DEFAULT_PROFILE_KIND,
      profileDisplayName(client.name, client.clientId),
    ],
  );
  return (rowCount ?? 0) > 0;
}
