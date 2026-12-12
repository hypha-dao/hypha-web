import type { AuthDbPool } from './db';
import { classifyClient, type ClientKind } from './consent';
import { replaceGrantIn, type GrantValue } from './grants';
import { clientIconPath } from './client-icon';
import { HYPHA_CHANNEL_ID } from './client-profiles';
import { channelSlugOfResource, kindOfResource } from './config';

/**
 * Space grants are kept per channel (#2781 PR 3b). An app's channel is the one its consent's MCP
 * resource names (as its tokens are), else the app's own channel (a token for the API resource).
 * The page shows and changes the grant on that channel, with the Spaces of that channel (PR 4: the
 * app lists them from the channel's own source, and checks a new choice against it).
 * A disconnect removes the app's grants on every channel.
 */
async function consentChannels(
  db: Pick<AuthDbPool, 'query'>,
  consents: readonly { clientId: string; resources: unknown }[],
): Promise<string[]> {
  const slugs = consents.map((c) => {
    const mcp = asArray(c.resources).find((r) => kindOfResource(r) === 'mcp');
    return mcp ? channelSlugOfResource(mcp) : null;
  });
  const clientIds = [...new Set(consents.map((c) => c.clientId))];
  const wanted = [...new Set(slugs.filter((s): s is string => s !== null))];
  const { rows: bySlug } = await db.query<{ id: string; slug: string }>(
    `select id, slug from channels where slug = any($1::text[])`,
    [wanted],
  );
  const { rows: own } = await db.query<{
    client_id: string;
    channel_id: string;
  }>(
    `select client_id, channel_id from client_profiles where client_id = any($1::text[])`,
    [clientIds],
  );
  return consents.map((c, i) => {
    const slug = slugs[i];
    const channel = slug
      ? bySlug.find((row) => row.slug === slug)?.id
      : own.find((row) => row.client_id === c.clientId)?.channel_id;
    // A channel that cannot be told falls back to Hypha, the only one before PR 3b.
    return channel ?? HYPHA_CHANNEL_ID;
  });
}

/**
 * One space an app may use, as the connected-apps page names it. Title and slug are read here only
 * for the Hypha channel (its Spaces are in this database); for another channel they are null and
 * the page names the Space from that channel's own list.
 */
export type ConnectedAppSpace = {
  id: number;
  title: string | null;
  slug: string | null;
};

export type ConnectedApp = {
  /**
   * The handle the connected-apps page acts on: the person's consent record id. The page never
   * shows or sends the client id; an action names this id and is checked against the person.
   */
  id: string;
  clientId: string;
  name: string | null;
  uri: string | null;
  kind: ClientKind;
  /** Link to the app's checked icon on our own host, or null (see `client-icon.ts`). */
  iconPath: string | null;
  scopes: string[];
  /** 'all', the spaces of an explicit grant, or null when the app has no grant (reads nothing). */
  spaces: 'all' | ConnectedAppSpace[] | null;
  /** The channel whose grant the page shows and changes (see `appChannel`). */
  channelId: string;
  /**
   * Whether the page can change the app's spaces: on every channel since PR 4 (the page lists the
   * Spaces of the app's channel; when they cannot be read it offers "all my spaces" only).
   */
  spacesEditable: boolean;
  /**
   * Whether the app reads spaces on the channel shown: the consent holds `spaces:read`, or a
   * choice is stored on that channel (only an approval with `spaces:read` stores one).
   */
  readsSpaces: boolean;
  connectedAt: Date;
  /** When the app last got a token (every refresh writes a new refresh token row). */
  lastActiveAt: Date | null;
};

/**
 * The channel whose grant the page shows and changes for one app: a Hypha choice the person still
 * holds stays on the page even when the consent's last approval was on another channel (the
 * library keeps one consent row per app), else the consent's channel. The same rule for the list
 * and the change, so a change lands where the page showed it.
 */
function appChannel(consentChannel: string, holdsHyphaChoice: boolean) {
  return holdsHyphaChoice ? HYPHA_CHANNEL_ID : consentChannel;
}

const asArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? (value as string[])
    : typeof value === 'string'
    ? (JSON.parse(value) as string[])
    : [];

/**
 * Apps a person has approved: one entry per consent record, newest first, with what each may
 * do and in which spaces. Only the person's own rows are read.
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
            c.scopes as scopes, c.resources as resources, c."createdAt" as "connectedAt",
            (select max(r."createdAt") from as_oauth_refresh_token r
              where r."userId" = c."userId" and r."clientId" = c."clientId") as "lastActiveAt"
       from as_oauth_consent c
       left join as_oauth_client cl on cl."clientId" = c."clientId"
      where c."userId" = $1
      order by c."createdAt" desc`,
    [personId],
  );
  const channels = await consentChannels(pool, rows);
  const grants = await pool.query<{
    clientId: string;
    channelId: string;
    mode: string;
  }>(
    `select "clientId", channel_id as "channelId", mode from as_client_grant where "userId" = $1`,
    [personId],
  );
  const explicit = await pool.query<{
    clientId: string;
    channelId: string;
    id: number;
    title: string | null;
    slug: string | null;
  }>(
    // Hypha's Spaces are in this database; another channel's ids are named by the page. A Hypha id
    // that names no Space any more (no foreign key since PR 4) is left out, as before.
    `select gs."clientId" as "clientId", gs.channel_id as "channelId", gs."spaceId" as id,
            s.title as title, s.slug as slug
       from as_client_grant_space gs
       left join spaces s on s.id = gs."spaceId" and gs.channel_id = $2
      where gs."userId" = $1 and (gs.channel_id <> $2 or s.id is not null)
      order by s.title nulls last, gs."spaceId"`,
    [personId, HYPHA_CHANNEL_ID],
  );
  const key = (clientId: string, channelId: string) =>
    `${channelId}\u0000${clientId}`;
  const spacesByClient = new Map<string, ConnectedAppSpace[]>();
  for (const row of explicit.rows) {
    const k = key(row.clientId, row.channelId);
    const list = spacesByClient.get(k) ?? [];
    list.push({ id: row.id, title: row.title, slug: row.slug });
    spacesByClient.set(k, list);
  }
  return rows.map((r, i) => {
    const kind = classifyClient({
      clientDiscoveryId: r.clientDiscoveryId,
      registration: r.registration,
    });
    const channelId = appChannel(
      channels[i]!,
      grants.rows.some(
        (g) => g.clientId === r.clientId && g.channelId === HYPHA_CHANNEL_ID,
      ),
    );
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
      spacesEditable: true,
      // A stored choice on the shown channel was written by an approval that had spaces:read,
      // and that connection's tokens may still carry it, even when the last approval left it out.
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

/** Every row of the pair that lets the app act or get tokens, consent first (see below). */
async function deletePair(
  tx: Pick<AuthDbPool, 'query'>,
  personId: string,
  clientId: string,
): Promise<void> {
  const pair = [personId, clientId];
  // Consent first: a token issued at the same time checks for it (`confirmStillConnected`) and
  // waits for this transaction; the token rows are deleted after, so one issued before the check
  // is removed here.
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
 * Disconnects one app for one person: deletes the consent record, every refresh and opaque
 * access token and the space grant for that pair, in one transaction, so the app cannot refresh
 * any more. A token issued while this runs is refused by `confirmStillConnected`. Already issued
 * JWT access tokens stay valid until they expire (10 minutes; they cannot be revoked
 * server-side). Better Auth's own consent delete only removes the consent row and leaves refresh
 * working, so it is not used.
 */
export async function disconnectApp(
  pool: AuthDbPool,
  personId: string,
  clientId: string,
): Promise<void> {
  await inTransaction(pool, (tx) => deletePair(tx, personId, clientId));
}

/**
 * Disconnect from the connected-apps page: the app is named by its consent record id and must
 * belong to the person. Returns false when it does not (nothing is touched).
 */
export async function disconnectConnectedApp(
  pool: AuthDbPool,
  personId: string,
  appId: string,
): Promise<boolean> {
  return inTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ clientId: string }>(
      'select "clientId" from as_oauth_consent where id = $1 and "userId" = $2 for update',
      [appId, personId],
    );
    const clientId = rows[0]?.clientId;
    if (!clientId) return false;
    await deletePair(tx, personId, clientId);
    return true;
  });
}

export type ChangeSpacesResult =
  | 'ok'
  | 'not_found'
  | 'no_read_scope'
  | 'not_editable';

/**
 * Changes which spaces a connected app may use, without disconnecting it. The new choice
 * replaces the stored grant exactly (it can narrow or widen, always by the person's explicit
 * choice) and reaches the app at its next token (refresh or re-authorization); access tokens
 * already issued keep the old list until they expire. Only an app of this person that was
 * approved with `spaces:read` can be changed: without it there is nothing to limit. The consent
 * row is locked exclusively while the grant is written, so two changes at the same time run one
 * after the other, and a disconnect at the same time cannot leave a grant behind.
 */
/** The app's consent row and the channel its Space choice is on (`appChannel`), as stored now. */
async function appChoiceChannel(
  db: Pick<AuthDbPool, 'query'>,
  personId: string,
  appId: string,
  lock: boolean,
) {
  const { rows } = await db.query<{
    clientId: string;
    scopes: unknown;
    resources: unknown;
  }>(
    `select "clientId", scopes, resources from as_oauth_consent where id = $1 and "userId" = $2${
      lock ? ' for update' : ''
    }`,
    [appId, personId],
  );
  const row = rows[0];
  if (!row) return null;
  const { rows: hyphaChoice } = await db.query(
    'select 1 from as_client_grant where "userId" = $1 and "clientId" = $2 and channel_id = $3',
    [personId, row.clientId, HYPHA_CHANNEL_ID],
  );
  const [consentChannel] = await consentChannels(db, [row]);
  return {
    row,
    holdsHyphaChoice: hyphaChoice.length > 0,
    channelId: appChannel(consentChannel!, hyphaChoice.length > 0),
  };
}

export async function changeConnectedAppSpaces(
  pool: AuthDbPool,
  personId: string,
  appId: string,
  value: GrantValue,
  /**
   * Checks an explicit list against the Spaces of the app's channel before it is stored; throws
   * `GrantError('unknown_space')` or `GrantError('space_check_unavailable')` to refuse (see
   * `assertChannelSpacesExist`). Called before the
   * transaction: it may read another channel's own database, which must not hold a connection and
   * its transaction open here.
   */
  checkSpaces: (channelId: string, ids: number[]) => Promise<void>,
  /**
   * The channel the page showed for the app (`ConnectedApp.channelId`). When the app's channel is
   * another one now (for example the Hypha choice was revoked after the page loaded), nothing is
   * written (`not_editable`): the person edited a choice that is gone, and the page asks to reload.
   * Without it (a page served before #2781 PR 4) only a Hypha choice can be changed.
   */
  expectedChannelId?: string,
): Promise<ChangeSpacesResult> {
  const shown = (channelId: string) =>
    expectedChannelId === undefined
      ? channelId === HYPHA_CHANNEL_ID
      : expectedChannelId === channelId;

  // 1. The channel as stored now, and the list checked against it, outside any transaction.
  const before = await appChoiceChannel(pool, personId, appId, false);
  if (!before) return 'not_found';
  if (!shown(before.channelId)) return 'not_editable';
  if (value !== 'all') await checkSpaces(before.channelId, value);

  // 2. Written only if the app's channel is still the one the list was checked against.
  return inTransaction(pool, async (tx) => {
    const now = await appChoiceChannel(tx, personId, appId, true);
    if (!now) return 'not_found';
    if (now.channelId !== before.channelId) return 'not_editable';
    const { row, channelId } = now;
    if (channelId !== HYPHA_CHANNEL_ID || !now.holdsHyphaChoice) {
      const { rows: stored } = await tx.query(
        'select 1 from as_client_grant where "userId" = $1 and "clientId" = $2 and channel_id = $3',
        [personId, row.clientId, channelId],
      );
      // As `readsSpaces` in the list: no stored choice, so the consent must hold the read scope.
      if (!stored.length && !asArray(row.scopes).includes('spaces:read'))
        return 'no_read_scope';
    }
    await replaceGrantIn(tx, personId, row.clientId, channelId, value);
    return 'ok';
  });
}

/**
 * Checked after every token the library issues (code exchange and refresh): the person still
 * has a consent record for the app. The library rotates a refresh token in two separate steps,
 * so a disconnect that lands between them would otherwise leave the new token usable. The
 * consent row is read with a share lock, which waits for a disconnect in progress:
 * - the check runs first: the disconnect deletes the tokens afterwards, the new one included;
 * - the disconnect runs first: no consent is found, the pair's tokens are deleted and the token
 *   is refused.
 * Returns false when the token must not be handed out.
 */
export async function confirmStillConnected(
  pool: AuthDbPool,
  personId: string,
  clientId: string,
): Promise<boolean> {
  return inTransaction(pool, async (tx) => {
    const { rows } = await tx.query(
      'select 1 from as_oauth_consent where "userId" = $1 and "clientId" = $2 for share',
      [personId, clientId],
    );
    if (rows.length > 0) return true;
    await deletePair(tx, personId, clientId);
    return false;
  });
}
