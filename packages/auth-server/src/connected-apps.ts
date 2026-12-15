import type { AuthDbPool } from './db';
import { classifyClient, type ClientKind } from './consent';
import { replaceGrantIn, type GrantValue } from './grants';
import { clientIconPath } from './client-icon';

/**
 * #2981: a person's consent for an app is kept per channel. The library stores one consent row per
 * (person, app, reference), and the reference is the channel id (`postLogin.consentReferenceId` in
 * `auth.ts`, by `channelOfResources`); it copies the reference to every access and refresh token
 * issued under that consent. So each row is one app on one channel: its scopes are what the person
 * approved there, its tokens are the ones with the same reference, and its Space choice is the
 * person's grant on that channel (`as_client_grant`, `as_client_grant_space`).
 *
 * The connected-apps page shows one entry per row, grouped by channel. A disconnect deletes one
 * row with its tokens and Space choice; the app's other channels keep working. The channel's own
 * permission for the app (`channel_client_grants`) is never touched here.
 */

/**
 * One space an app may use, as the connected-apps page names it. The authorization server names a
 * Space by id only: its title and slug come from the channel's own list on the page. Kept as
 * nullable fields so a page served before #2981 reads the same shape.
 */
export type ConnectedAppSpace = {
  id: number;
  title: string | null;
  slug: string | null;
};

export type ConnectedApp = {
  /**
   * The handle the connected-apps page acts on: the person's consent record id for this app on
   * this channel. The page never shows or sends the client id; an action names this id and is
   * checked against the person.
   */
  id: string;
  clientId: string;
  name: string | null;
  uri: string | null;
  kind: ClientKind;
  /** Link to the app's checked icon on our own host, or null (see `client-icon.ts`). */
  iconPath: string | null;
  /** What the person approved for the app on this channel. */
  scopes: string[];
  /** 'all', the spaces of an explicit grant, or null when the app has no grant (reads nothing). */
  spaces: 'all' | ConnectedAppSpace[] | null;
  /** The channel of this consent (its reference). */
  channelId: string;
  /** The channel's display name, for the page's tab. */
  channelName: string;
  /**
   * Whether the page can change the app's spaces: always (the page lists the Spaces of the app's
   * channel; when they cannot be read it offers "all my spaces" only).
   */
  spacesEditable: boolean;
  /**
   * Whether the app reads spaces on this channel: the consent holds `spaces:read`, or a choice is
   * stored on the channel (only an approval with `spaces:read` stores one).
   */
  readsSpaces: boolean;
  connectedAt: Date;
  /** When the app last got a token on this channel (every refresh writes a new refresh token row). */
  lastActiveAt: Date | null;
};

const asArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? (value as string[])
    : typeof value === 'string'
    ? (JSON.parse(value) as string[])
    : [];

/**
 * Apps a person has approved: one entry per consent record (one app on one channel), newest
 * first, with what each may do and in which spaces. Only the person's own rows are read. A row
 * whose reference names no channel (one approved between migration 0122 and its deploy) is left
 * out: its tokens are refused (`confirmStillConnected`), and the app asks to connect again.
 */
export async function listConnectedApps(
  pool: Pick<AuthDbPool, 'query'>,
  personId: string,
): Promise<ConnectedApp[]> {
  const { rows } = await pool.query(
    `select c.id as id, c."clientId" as "clientId", cl.name as name, cl.uri as uri,
            cl.id as "clientRowId", cl.icon as icon,
            cl."clientDiscoveryId" as "clientDiscoveryId",
            cl.metadata->>'registration' as registration,
            c.scopes as scopes, c."createdAt" as "connectedAt",
            ch.id::text as "channelId", ch.display_name as "channelName",
            (select max(r."createdAt") from as_oauth_refresh_token r
              where r."userId" = c."userId" and r."clientId" = c."clientId"
                and r."referenceId" = c."referenceId") as "lastActiveAt"
       from as_oauth_consent c
       join channels ch on ch.id::text = c."referenceId"
       left join as_oauth_client cl on cl."clientId" = c."clientId"
      where c."userId" = $1
      order by c."createdAt" desc, c.id`,
    [personId],
  );
  const grants = await pool.query<{
    clientId: string;
    channelId: string;
    mode: string;
  }>(
    `select "clientId", channel_id::text as "channelId", mode from as_client_grant where "userId" = $1`,
    [personId],
  );
  const explicit = await pool.query<{
    clientId: string;
    channelId: string;
    id: number;
  }>(
    `select "clientId", channel_id::text as "channelId", "spaceId" as id
       from as_client_grant_space
      where "userId" = $1
      order by "spaceId"`,
    [personId],
  );
  const key = (clientId: string, channelId: string) =>
    `${channelId}\u0000${clientId}`;
  const spacesByClient = new Map<string, ConnectedAppSpace[]>();
  for (const row of explicit.rows) {
    const k = key(row.clientId, row.channelId);
    const list = spacesByClient.get(k) ?? [];
    list.push({ id: row.id, title: null, slug: null });
    spacesByClient.set(k, list);
  }
  return rows.map((r) => {
    const kind = classifyClient({
      clientDiscoveryId: r.clientDiscoveryId,
      registration: r.registration,
    });
    const channelId: string = r.channelId;
    const mode = grants.rows.find(
      (g) => g.clientId === r.clientId && g.channelId === channelId,
    )?.mode;
    return {
      id: r.id,
      clientId: r.clientId,
      name: r.name ?? null,
      uri: r.uri ?? null,
      kind,
      iconPath: clientIconPath({
        rowId: r.clientRowId,
        kind,
        clientId: r.clientId,
        icon: r.icon,
      }),
      scopes: asArray(r.scopes),
      spaces:
        mode === 'all'
          ? 'all'
          : mode === 'spaces'
          ? spacesByClient.get(key(r.clientId, channelId)) ?? []
          : null,
      channelId,
      channelName: r.channelName,
      spacesEditable: true,
      // A stored choice on the channel was written by an approval that had spaces:read, and that
      // connection's tokens may still carry it, even when the last approval left it out.
      readsSpaces:
        asArray(r.scopes).includes('spaces:read') || mode !== undefined,
      connectedAt: r.connectedAt,
      lastActiveAt: r.lastActiveAt ?? null,
    };
  });
}

/** Runs `work` in one transaction on its own connection. */
async function inTransaction<T>(
  pool: AuthDbPool,
  work: (tx: Pick<AuthDbPool, 'query'>) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Every row that lets the app act or get tokens on one channel, consent first (see
 * `confirmStillConnected`): the consent with that reference, the tokens issued under it, and the
 * person's Space choice there.
 */
async function deleteChannelConnection(
  tx: Pick<AuthDbPool, 'query'>,
  personId: string,
  clientId: string,
  channelId: string,
): Promise<void> {
  const values = [personId, clientId, channelId];
  await tx.query(
    'delete from as_oauth_consent where "userId" = $1 and "clientId" = $2 and "referenceId" = $3',
    values,
  );
  await tx.query(
    'delete from as_oauth_access_token where "userId" = $1 and "clientId" = $2 and "referenceId" = $3',
    values,
  );
  await tx.query(
    'delete from as_oauth_refresh_token where "userId" = $1 and "clientId" = $2 and "referenceId" = $3',
    values,
  );
  await tx.query(
    'delete from as_client_grant where "userId" = $1 and "clientId" = $2 and channel_id::text = $3',
    values,
  );
}

/** Every row of the pair on every channel, consent first (see `confirmStillConnected`). */
async function deletePair(
  tx: Pick<AuthDbPool, 'query'>,
  personId: string,
  clientId: string,
): Promise<void> {
  const pair = [personId, clientId];
  await tx.query(
    'delete from as_oauth_consent where "userId" = $1 and "clientId" = $2',
    pair,
  );
  await tx.query(
    'delete from as_oauth_access_token where "userId" = $1 and "clientId" = $2',
    pair,
  );
  await tx.query(
    'delete from as_oauth_refresh_token where "userId" = $1 and "clientId" = $2',
    pair,
  );
  await tx.query(
    'delete from as_client_grant where "userId" = $1 and "clientId" = $2',
    pair,
  );
}

/**
 * Disconnects one app for one person on every channel: deletes every consent record, every
 * refresh and opaque access token and every Space choice for that pair, in one transaction, so
 * the app cannot refresh anywhere. A token issued while this runs is refused by
 * `confirmStillConnected`. Already issued JWT access tokens stay valid until they expire (10
 * minutes; they cannot be revoked server-side). Better Auth's own consent delete only removes the
 * consent row and leaves refresh working, so it is not used.
 */
export async function disconnectApp(
  pool: AuthDbPool,
  personId: string,
  clientId: string,
): Promise<void> {
  await inTransaction(pool, (tx) => deletePair(tx, personId, clientId));
}

/**
 * Disconnect from the connected-apps page: the app is named by its consent record id, which must
 * belong to the person (false, nothing touched, when it does not). Ends the app's access on that
 * record's channel only: its consent there (the app asks again there), its tokens there and the
 * person's Space choice there. The app's other channels keep working. When no other channel is
 * left, it is the full disconnect (`disconnectApp`). All the pair's consent rows are locked first,
 * so two disconnects of the same app at the same time run one after the other.
 */
export async function disconnectConnectedApp(
  pool: AuthDbPool,
  personId: string,
  appId: string,
): Promise<boolean> {
  return inTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ clientId: string }>(
      'select "clientId" from as_oauth_consent where id = $1 and "userId" = $2',
      [appId, personId],
    );
    const clientId = rows[0]?.clientId;
    if (!clientId) return false;
    const { rows: pair } = await tx.query<{
      id: string;
      referenceId: string | null;
    }>(
      `select id, "referenceId" from as_oauth_consent
        where "userId" = $1 and "clientId" = $2 order by id for update`,
      [personId, clientId],
    );
    const target = pair.find((row) => row.id === appId);
    // Deleted by a disconnect that held the lock first.
    if (!target) return false;
    const others = pair.filter(
      (row) => row.id !== appId && row.referenceId !== target.referenceId,
    );
    if (!target.referenceId || others.length === 0) {
      await deletePair(tx, personId, clientId);
      return true;
    }
    await deleteChannelConnection(tx, personId, clientId, target.referenceId);
    return true;
  });
}

export type ChangeSpacesResult =
  | 'ok'
  | 'not_found'
  | 'no_read_scope'
  | 'not_editable';

/** The person's consent row named by the page, with its channel (its reference). */
async function appConsent(
  db: Pick<AuthDbPool, 'query'>,
  personId: string,
  appId: string,
  lock: boolean,
) {
  const { rows } = await db.query<{
    clientId: string;
    scopes: unknown;
    channelId: string | null;
  }>(
    `select "clientId", scopes, "referenceId" as "channelId"
       from as_oauth_consent where id = $1 and "userId" = $2${
         lock ? ' for update' : ''
       }`,
    [appId, personId],
  );
  return rows[0] ?? null;
}

/**
 * Changes which spaces a connected app may use on the channel of the named consent, without
 * disconnecting it. The new choice replaces the stored grant exactly (it can narrow or widen,
 * always by the person's explicit choice) and reaches the app at its next token on that channel
 * (refresh or re-authorization); access tokens already issued keep the old list until they expire.
 * Only an app of this person that was approved with `spaces:read` there, or holds a choice there,
 * can be changed: without it there is nothing to limit. The consent row is locked exclusively while
 * the grant is written, so two changes at the same time run one after the other, and a disconnect
 * at the same time cannot leave a grant behind.
 */
export async function changeConnectedAppSpaces(
  pool: AuthDbPool,
  personId: string,
  appId: string,
  value: GrantValue,
  /**
   * Checks an explicit list against the Spaces of the app's channel before it is stored; throws
   * `GrantError('unknown_space')` or `GrantError('space_check_unavailable')` to refuse (see
   * `assertChannelSpacesExist`). Called before the transaction: it may read another channel's own
   * database, which must not hold a connection and its transaction open here.
   */
  checkSpaces: (channelId: string, ids: number[]) => Promise<void>,
  /**
   * The channel the page showed for the app (`ConnectedApp.channelId`). A consent row's channel
   * never changes, so a different one means the page is not this row's: nothing is written
   * (`not_editable`), and the page asks to reload.
   */
  expectedChannelId?: string,
): Promise<ChangeSpacesResult> {
  // 1. The row and its channel, and the list checked against it, outside any transaction.
  const before = await appConsent(pool, personId, appId, false);
  if (!before) return 'not_found';
  const channelId = before.channelId;
  if (!channelId) return 'not_editable';
  if (expectedChannelId !== undefined && expectedChannelId !== channelId)
    return 'not_editable';
  if (value !== 'all') await checkSpaces(channelId, value);

  // 2. Written only while the row still exists (a disconnect meanwhile wins).
  return inTransaction(pool, async (tx) => {
    const row = await appConsent(tx, personId, appId, true);
    if (!row) return 'not_found';
    const { rows: stored } = await tx.query(
      'select 1 from as_client_grant where "userId" = $1 and "clientId" = $2 and channel_id::text = $3',
      [personId, row.clientId, channelId],
    );
    // As `readsSpaces` in the list: no stored choice, so the consent must hold the read scope.
    if (!stored.length && !asArray(row.scopes).includes('spaces:read'))
      return 'no_read_scope';
    await replaceGrantIn(tx, personId, row.clientId, channelId, value);
    return 'ok';
  });
}

/**
 * Checked after every token the library issues (code exchange and refresh): the person still has
 * a consent record for the app on the token's channel. The library rotates a refresh token in two
 * separate steps, so a disconnect that lands between them would otherwise leave the new token
 * usable. The consent row is read with a share lock, which waits for a disconnect in progress:
 * - the check runs first: the disconnect deletes the channel's tokens afterwards, the new one
 *   included;
 * - the disconnect runs first: no consent is found, the channel's tokens are deleted and the token
 *   is refused.
 * Returns false when the token must not be handed out.
 */
export async function confirmStillConnected(
  pool: AuthDbPool,
  personId: string,
  clientId: string,
  channelId: string,
): Promise<boolean> {
  return inTransaction(pool, async (tx) => {
    const { rows } = await tx.query(
      `select 1 from as_oauth_consent
        where "userId" = $1 and "clientId" = $2 and "referenceId" = $3 for share`,
      [personId, clientId, channelId],
    );
    if (rows.length > 0) return true;
    await deleteChannelConnection(tx, personId, clientId, channelId);
    return false;
  });
}
