import type { AuthDbPool } from './db';
import { HYPHA_CHANNEL_ID } from './client-profiles';

/**
 * Per-space grants (#2610 G2a). What a person lets one AI client read, stored per person and
 * client and put into the access token as the `space_grants` claim:
 * - `'all'`: everything the person can see, spaces joined later included;
 * - a list of database space ids (numbers): only those spaces, no sub-spaces, nothing joined later.
 * The resource side still intersects with the person's own rights, so a grant never gives more
 * than the person has. Database ids are not secrets.
 */
export const SPACE_GRANTS_CLAIM = 'space_grants';
/** Most spaces an explicit grant can name (keeps the token small). "All" has no limit. */
export const MAX_SPACE_GRANTS = 200;
/** The only level in this release. 'write' is reserved. */
export const GRANT_LEVEL_READ = 'read';

export type GrantValue = 'all' | number[];

export class GrantError extends Error {
  constructor(
    readonly code:
      | 'invalid_request'
      | 'unknown_space'
      | 'too_many_spaces'
      | 'space_check_unavailable',
  ) {
    super(code);
    this.name = 'GrantError';
  }
}

/**
 * Reads the consent body field. Strict: `"all"`, or a non-empty list of distinct positive
 * integers of at most {@link MAX_SPACE_GRANTS}. Anything else throws and nothing is stored.
 */
export function parseGrantInput(raw: unknown): GrantValue {
  if (raw === 'all') return 'all';
  if (!Array.isArray(raw) || raw.length === 0)
    throw new GrantError('invalid_request');
  if (raw.length > MAX_SPACE_GRANTS) throw new GrantError('too_many_spaces');
  const ids = new Set<number>();
  for (const id of raw) {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0)
      throw new GrantError('invalid_request');
    ids.add(id);
  }
  return [...ids];
}

/**
 * Validates a claim read from a verified token. Fail closed: anything that is not `"all"` or a
 * list of at most {@link MAX_SPACE_GRANTS} distinct positive safe integers is refused (null),
 * never widened. An empty list is valid and grants nothing.
 */
export function parseGrantClaim(raw: unknown): GrantValue | null {
  if (raw === 'all') return 'all';
  if (!Array.isArray(raw) || raw.length > MAX_SPACE_GRANTS) return null;
  const seen = new Set<number>();
  for (const id of raw) {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0)
      return null;
    if (seen.has(id)) return null;
    seen.add(id);
  }
  return [...seen];
}

type Snapshot = GrantValue | null;

/*
 * Space grants are kept per channel (#2781 PR 3b, K148 D9): the same app on two channels has two
 * choices, and space ids are only unique within one channel's database. `channelId` is the channel
 * of the resource the token or the approval is for; it is never inferred.
 */

/** What is stored now for the person, client and channel; null when there is no grant row. */
export async function readGrant(
  pool: Pick<AuthDbPool, 'query'>,
  personId: string,
  clientId: string,
  channelId: string,
): Promise<Snapshot> {
  const head = await pool.query<{ mode: string }>(
    'select mode from as_client_grant where "userId" = $1 and "clientId" = $2 and channel_id = $3',
    [personId, clientId, channelId],
  );
  const mode = head.rows[0]?.mode;
  if (!mode) return null;
  if (mode === 'all') return 'all';
  // The space rows have no foreign key to `spaces` since #2781 PR 4 (another channel's Spaces live
  // in its own database). For the Hypha channel a deleted Space is left out here, as the dropped
  // cascade did: it is never shown or minted. Another channel's ids are checked against its source
  // when they are stored.
  const rows = await pool.query<{ spaceId: number }>(
    `select gs."spaceId" from as_client_grant_space gs
      where gs."userId" = $1 and gs."clientId" = $2 and gs.channel_id = $3
        and (gs.channel_id <> $4::uuid or exists (select 1 from spaces s where s.id = gs."spaceId"))
      order by gs."spaceId"`,
    [personId, clientId, channelId, HYPHA_CHANNEL_ID],
  );
  return rows.rows.map((r) => r.spaceId);
}

/**
 * The claim for a token: the stored grant on the token's channel, or an empty list when there is
 * none (nothing is granted; never "all"). Throws when a stored list is over the cap so no
 * oversized claim is minted.
 */
export async function grantClaimFor(
  pool: Pick<AuthDbPool, 'query'>,
  personId: string,
  clientId: string,
  channelId: string,
): Promise<GrantValue> {
  const grant = await readGrant(pool, personId, clientId, channelId);
  if (grant === null) return [];
  if (grant !== 'all' && grant.length > MAX_SPACE_GRANTS)
    throw new GrantError('too_many_spaces');
  return grant;
}

/**
 * Replaces the stored grant for the person, client and channel inside a transaction the caller
 * has opened (`tx` is a connection in a transaction). `null` removes it.
 */
export async function replaceGrantIn(
  tx: Pick<AuthDbPool, 'query'>,
  personId: string,
  clientId: string,
  channelId: string,
  value: Snapshot,
): Promise<void> {
  await tx.query(
    'delete from as_client_grant where "userId" = $1 and "clientId" = $2 and channel_id = $3',
    [personId, clientId, channelId],
  );
  if (value === null) return;
  await tx.query(
    `insert into as_client_grant ("userId", "clientId", channel_id, mode, level) values ($1, $2, $3, $4, $5)`,
    [
      personId,
      clientId,
      channelId,
      value === 'all' ? 'all' : 'spaces',
      GRANT_LEVEL_READ,
    ],
  );
  if (value !== 'all') {
    await tx.query(
      `insert into as_client_grant_space ("userId", "clientId", channel_id, "spaceId", level)
       select $1, $2, $3, s, $5 from unnest($4::int[]) as s`,
      [personId, clientId, channelId, value, GRANT_LEVEL_READ],
    );
  }
}

/**
 * Replaces the stored grant for the person, client and channel in one transaction. `null` removes
 * it. The channel's grant for the client is read with a share lock and must be active: a revoke in
 * progress either finishes first (nothing is written, this throws) or waits for this commit and
 * then deletes what was written, so a revoked channel grant never keeps a space choice.
 */
export async function writeGrant(
  pool: AuthDbPool,
  personId: string,
  clientId: string,
  channelId: string,
  value: Snapshot,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query(
      `select 1 from channel_client_grants
        where channel_id = $1 and client_id = $2 and status = 'active' for share`,
      [channelId, clientId],
    );
    if (!rows.length) throw new Error('channel grant not active');
    await replaceGrantIn(client, personId, clientId, channelId, value);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Where the consent page's space picker starts. A new connection (no stored grant) and a stored
 * "all" start on "All my spaces", as before. A stored list starts on "Only the spaces I choose"
 * with that list ticked, so an approval given without touching the picker never widens it:
 * - spaces the person can no longer pick (not in `pickerSpaceIds`) are left out: narrower only;
 * - when the person's spaces could not be loaded (`pickerSpaceIds` null), the stored list is kept
 *   as it is (`keptUnlisted`), because offering only "All my spaces" would widen it.
 */
export function initialSpaceChoice(
  current: GrantValue | null,
  pickerSpaceIds: readonly number[] | null,
): { mode: 'all' | 'spaces'; chosen: number[]; keptUnlisted: boolean } {
  if (current === null || current === 'all') {
    return {
      mode: 'all',
      chosen: (pickerSpaceIds ?? []).slice(0, MAX_SPACE_GRANTS),
      keptUnlisted: false,
    };
  }
  if (pickerSpaceIds === null) {
    return {
      mode: 'spaces',
      chosen: current.slice(0, MAX_SPACE_GRANTS),
      keptUnlisted: true,
    };
  }
  const pickable = new Set(pickerSpaceIds);
  return {
    mode: 'spaces',
    chosen: current.filter((id) => pickable.has(id)).slice(0, MAX_SPACE_GRANTS),
    keptUnlisted: false,
  };
}

/**
 * Every listed space must exist in this database; a grant for an unknown id is refused. The Hypha
 * channel's check (its Spaces are here); see `assertChannelSpacesExist` for any channel.
 */
export async function assertSpacesExist(
  pool: Pick<AuthDbPool, 'query'>,
  ids: number[],
): Promise<void> {
  const { rows } = await pool.query<{ n: number }>(
    'select count(*)::int as n from spaces where id = any($1::int[])',
    [ids],
  );
  if ((rows[0]?.n ?? 0) !== ids.length) throw new GrantError('unknown_space');
}

/**
 * Every listed Space must exist in the channel's own data (#2781 PR 4: the grant table has no
 * foreign key to a Space, since a channel's Spaces may live in another database). The Hypha
 * channel is checked in this database; another channel through `check`, which reads the channel's
 * source. Without `check`, or when it cannot answer, the list is refused as
 * `space_check_unavailable`; an id it does not have, as `unknown_space`.
 */
export async function assertChannelSpacesExist(
  pool: Pick<AuthDbPool, 'query'>,
  channelId: string,
  ids: number[],
  check:
    | ((channelId: string, ids: readonly number[]) => Promise<boolean>)
    | undefined,
): Promise<void> {
  if (channelId === HYPHA_CHANNEL_ID) return assertSpacesExist(pool, ids);
  // Without a way to read the channel's Spaces, or when it cannot answer now, the list cannot be
  // checked: refused as unavailable (try again), not as a wrong choice.
  if (!check) throw new GrantError('space_check_unavailable');
  let found: boolean;
  try {
    found = await check(channelId, ids);
  } catch {
    throw new GrantError('space_check_unavailable');
  }
  if (!found) throw new GrantError('unknown_space');
}
