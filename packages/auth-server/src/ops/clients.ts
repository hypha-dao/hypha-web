import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { validatePublicClientJwks } from '@better-auth/oauth-provider/internal';
import { withImpliedScopes } from '../auth';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  AUTH_SERVER_SCOPES,
  MCP_READ_SCOPES,
  MCP_WRITE_SCOPES,
  RETIRED_SCOPES,
} from '../config';
import { isAcceptableRedirectUri } from '../registration';
import { REGISTERED_CLIENT_MARKER } from '../consent';
import {
  CLIENT_PROFILE_KINDS,
  type ClientProfileKind,
  type ClientProfileStatus,
} from './constants';
import {
  OpsError,
  inTransaction,
  isUniqueViolation,
  type OpsContext,
  type Tx,
} from './context';
import { writeAudit } from './audit';
import { lockChannel, requirePerson, validateDisplayName } from './channels';
import { setClientState } from './client-state';
import { createOwnChannelGrantIn, requireGrantableScopes } from './grants';

/**
 * Client commands (#2781). A client is one authorization-server OAuth app (`client_id`); the AS
 * row says how it authenticates and where it may send people back, the profile says which channel
 * it belongs to and what kind of client it is, and its grant on that channel says up to which
 * scopes the channel allows it (PR 3b). All are written here in one transaction.
 *
 * Client types (`auth`), all with the same grants: `authorization_code` and `refresh_token`
 * (`client_credentials` is off until the first logged-out v2 route, R3), PKCE always required:
 *
 * | auth          | token endpoint auth      | secret                         |
 * | ------------- | ------------------------ | ------------------------------ |
 * | `secret`      | `client_secret_basic`    | 32 random bytes, shown once    |
 * | `secret-post` | `client_secret_post`     | same                           |
 * | `jwt`         | `private_key_jwt`        | none: the client's public keys |
 * | `public`      | `none` (PKCE only)       | none                           |
 *
 * Rows written here are marked `registered` (like a hand-set client such as Cursor): the consent
 * page treats them as pre-registered with Hypha.
 */
export const CLIENT_AUTH_TYPES = [
  'secret',
  'secret-post',
  'jwt',
  'public',
] as const;
export type ClientAuthType = (typeof CLIENT_AUTH_TYPES)[number];

const AUTH_METHOD: Record<ClientAuthType, string> = {
  secret: 'client_secret_basic',
  'secret-post': 'client_secret_post',
  jwt: 'private_key_jwt',
  public: 'none',
};
export const CLIENT_GRANT_TYPES = ['authorization_code', 'refresh_token'];
const CLIENT_ID_PATTERN = /^[A-Za-z0-9._~:/-]{1,200}$/;
const MAX_REDIRECT_URIS = 5;
const MAX_ALLOWED_ORIGINS = 10;

/**
 * The library stores a client secret as the SHA-256 of the value, base64url without padding
 * (its default `hashed` storage). Pinned by a test that authenticates with a script-made secret
 * through the real server.
 */
export function hashClientSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('base64url');
}

const newSecret = () => randomBytes(32).toString('base64url');

export type ClientProfileRow = {
  client_id: string;
  channel_id: string;
  kind: ClientProfileKind;
  display_name: string;
  status: ClientProfileStatus;
};

/** The profile of a client, locked for the transaction. */
export async function lockProfile(
  tx: Tx,
  clientId: string,
): Promise<ClientProfileRow> {
  const { rows } = await tx.query<ClientProfileRow>(
    `select client_id, channel_id, kind, display_name, status
       from client_profiles where client_id = $1 for update`,
    [clientId],
  );
  if (!rows[0])
    throw new OpsError(
      'not_found',
      `no profile for client "${clientId}" (a client without one is reported by reconcile)`,
    );
  return rows[0];
}

function parseJwks(raw: unknown): unknown {
  const parsed = validatePublicClientJwks(raw);
  if (!parsed.valid) throw new OpsError('invalid', `jwks: ${parsed.error}`);
  return parsed.jwks;
}

/** Browser origins: scheme://host[:port], no path, no wildcard; deduplicated, at most ten. */
function validateOrigins(raw: readonly string[] | undefined): string[] {
  const origins = [...new Set(raw ?? [])];
  if (origins.length > MAX_ALLOWED_ORIGINS)
    throw new OpsError(
      'invalid',
      `at most ${MAX_ALLOWED_ORIGINS} allowed origins`,
    );
  for (const origin of origins) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new OpsError('invalid', `"${origin}" is not an origin`);
    }
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.origin !== origin ||
      origin.includes('*')
    )
      throw new OpsError(
        'invalid',
        `"${origin}" is not an origin (use scheme://host[:port], no path)`,
      );
  }
  return origins;
}

function requireKnownScopes(scopes: readonly string[]): void {
  const known = AUTH_SERVER_SCOPES as readonly string[];
  for (const scope of scopes)
    if (!known.includes(scope))
      throw new OpsError('invalid', `unknown scope "${scope}"`);
}

/** The scopes asked for a client, checked: known, and none that no route uses. */
function validateScopes(scopes: readonly string[] | undefined): string[] {
  const requested = scopes?.length ? scopes : ['spaces:read'];
  requireKnownScopes(requested);
  for (const scope of requested)
    if ((RETIRED_SCOPES as readonly string[]).includes(scope))
      throw new OpsError(
        'invalid',
        `scope "${scope}" is no longer offered: no route uses it`,
      );
  // The authorize hook adds offline_access, and spaces:read next to a write scope, to every
  // request; the row must be able to carry what the hook will add.
  return [...new Set(withImpliedScopes(requested))];
}

export type CreateClientInput = {
  channelSlug: string;
  kind: ClientProfileKind;
  auth: ClientAuthType;
  displayName: string;
  redirectUris: readonly string[];
  scopes?: readonly string[];
  /** Resource identifiers the client may get tokens for. Default for `mcp_host`: the MCP resource. */
  resources?: readonly string[];
  /** The client's public keys (`{ keys: [...] }`), required for `jwt`. */
  jwks?: unknown;
  /** A fixed client id (a well-known app); default a random one. */
  clientId?: string;
  ownerPersonId?: number | null;
  contactEmail?: string;
  description?: string;
  allowedOrigins?: readonly string[];
};

export type CreateClientResult = {
  clientId: string;
  channel: string;
  kind: ClientProfileKind;
  auth: ClientAuthType;
  resources: string[];
  scopes: string[];
  /** Shown once by the caller; never stored in clear text, never logged, never audited. */
  clientSecret?: string;
};

export async function createClient(
  ctx: OpsContext,
  input: CreateClientInput,
): Promise<CreateClientResult> {
  if (!(CLIENT_PROFILE_KINDS as readonly string[]).includes(input.kind))
    throw new OpsError(
      'invalid',
      `kind must be one of ${CLIENT_PROFILE_KINDS.join(', ')}`,
    );
  if (!(CLIENT_AUTH_TYPES as readonly string[]).includes(input.auth))
    throw new OpsError(
      'invalid',
      `auth must be one of ${CLIENT_AUTH_TYPES.join(', ')}`,
    );
  const displayName = validateDisplayName(input.displayName);
  const allowedOrigins = validateOrigins(input.allowedOrigins);
  const redirects = [...input.redirectUris];
  if (
    redirects.length < 1 ||
    redirects.length > MAX_REDIRECT_URIS ||
    !redirects.every(isAcceptableRedirectUri)
  )
    throw new OpsError(
      'invalid',
      `1-${MAX_REDIRECT_URIS} redirect URIs: https, or http on localhost, 127.0.0.1 or [::1], without fragments`,
    );
  const clientId = input.clientId ?? randomBytes(24).toString('base64url');
  if (!CLIENT_ID_PATTERN.test(clientId))
    throw new OpsError(
      'invalid',
      'client id has characters that are not allowed',
    );
  const scopes = validateScopes(input.scopes);
  requireGrantableScopes(scopes);
  const jwks = input.auth === 'jwt' ? parseJwks(input.jwks) : null;
  if (input.auth !== 'jwt' && input.jwks !== undefined)
    throw new OpsError('invalid', 'jwks is only for auth "jwt"');
  const named = [...new Set(input.resources ?? [])];
  const secret =
    input.auth === 'secret' || input.auth === 'secret-post'
      ? newSecret()
      : undefined;
  // A loopback http redirect makes a native app, https a web app (the library's own rule).
  const applicationType = redirects.every((uri) => uri.startsWith('https:'))
    ? 'web'
    : 'native';

  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.channelSlug);
    if (channel.status === 'revoked' || channel.status === 'suspended')
      throw new OpsError(
        'state',
        `channel "${channel.slug}" is ${channel.status}: no new clients`,
      );
    // Only the Hypha channel has a default MCP resource. Another channel is reached through its
    // own resource (K145), so its clients name theirs.
    const defaults =
      !named.length &&
      input.kind === 'mcp_host' &&
      channel.id === HYPHA_CHANNEL_ID
        ? [...new Set(ctx.mcpResources)]
        : [];
    let resources = named.length ? named : defaults;
    if (resources.length === 0)
      throw new OpsError(
        'invalid',
        'name at least one resource the client may use (a client with none gets no token); only the Hypha channel has a default MCP resource',
      );
    if (input.ownerPersonId != null)
      await requirePerson(tx, input.ownerPersonId);
    const { rows: known } = await tx.query<{ identifier: string }>(
      `select identifier from as_oauth_resource where identifier = any($1::text[])`,
      [resources],
    );
    const isKnown = (id: string) => known.some((row) => row.identifier === id);
    // A default the server has not declared yet (`/mcp/hypha` before the first start of this
    // version) is left out rather than refused; a named resource must exist.
    if (!named.length && resources.some(isKnown))
      resources = resources.filter(isKnown);
    const missing = resources.filter((id) => !isKnown(id));
    if (missing.length)
      throw new OpsError(
        'not_found',
        `resource not known to the authorization server: ${missing.join(', ')}`,
      );
    try {
      await tx.query(
        `insert into as_oauth_client
           (id, "clientId", "clientSecret", name, "redirectUris", scopes, "clientCredentialsScopes",
            "tokenEndpointAuthMethod", "grantTypes", "responseTypes", "requirePKCE", "skipConsent",
            disabled, "applicationType", jwks, metadata, "createdAt", "updatedAt")
         values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, '[]'::jsonb, $7, $8::jsonb, '["code"]'::jsonb,
                 true, false, false, $9, $10, $11::jsonb, now(), now())`,
        [
          randomUUID(),
          clientId,
          secret ? hashClientSecret(secret) : null,
          displayName,
          JSON.stringify(redirects),
          JSON.stringify(scopes),
          AUTH_METHOD[input.auth],
          JSON.stringify(CLIENT_GRANT_TYPES),
          applicationType,
          jwks ? JSON.stringify(jwks) : null,
          JSON.stringify({ registration: REGISTERED_CLIENT_MARKER }),
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error))
        throw new OpsError('conflict', `client "${clientId}" already exists`);
      throw error;
    }
    for (const resource of resources)
      await tx.query(
        `insert into as_oauth_client_resource (id, "clientId", "resourceId", "createdAt")
         values ($1, $2, $3, now())`,
        [randomUUID(), clientId, resource],
      );
    try {
      await tx.query(
        `insert into client_profiles
           (client_id, channel_id, kind, display_name, owner_person_id, contact_email, description,
            status, allowed_origins)
         values ($1, $2, $3, $4, $5, $6, $7, 'active', $8::text[])`,
        [
          clientId,
          channel.id,
          input.kind,
          displayName,
          input.ownerPersonId ?? null,
          input.contactEmail ?? null,
          input.description ?? null,
          allowedOrigins,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error))
        throw new OpsError(
          'conflict',
          `a profile for client "${clientId}" already exists`,
        );
      throw error;
    }
    // Every client has a grant on its own channel (K148 D5), its ceiling being the client's scopes.
    await createOwnChannelGrantIn(ctx, tx, channel, clientId, scopes);
    await writeAudit(tx, ctx.actor, {
      action: 'client.create',
      channelId: channel.id,
      clientId,
      detail: {
        channel: channel.slug,
        kind: input.kind,
        auth: input.auth,
        displayName,
        scopes,
        resources,
        redirectUriCount: redirects.length,
      },
    });
    return {
      clientId,
      channel: channel.slug,
      kind: input.kind,
      auth: input.auth,
      resources,
      scopes,
      ...(secret ? { clientSecret: secret } : {}),
    };
  });
}

/**
 * New credentials for an existing client. A secret client gets a new secret (shown once; the old
 * one stops working at once); a `jwt` client gets a new key set (`jwks`); a public client has
 * nothing to rotate. Tokens already issued are not revoked: use `revoke` for that.
 */
export async function rotateClient(
  ctx: OpsContext,
  input: { clientId: string; jwks?: unknown },
): Promise<{ clientId: string; auth: ClientAuthType; clientSecret?: string }> {
  return inTransaction(ctx, async (tx) => {
    const profile = await lockProfile(tx, input.clientId);
    if (profile.status === 'revoked')
      throw new OpsError('state', `client "${input.clientId}" is revoked`);
    const { rows } = await tx.query<{ method: string | null }>(
      `select "tokenEndpointAuthMethod" as method from as_oauth_client where "clientId" = $1 for update`,
      [input.clientId],
    );
    if (!rows[0])
      throw new OpsError(
        'not_found',
        `no authorization-server client "${input.clientId}"`,
      );
    // No stored method means the library default, a basic-auth secret.
    const method = rows[0].method ?? AUTH_METHOD.secret;
    const auth = (Object.keys(AUTH_METHOD) as ClientAuthType[]).find(
      (type) => AUTH_METHOD[type] === method,
    );
    if (!auth)
      throw new OpsError(
        'state',
        `client "${input.clientId}" has an unknown auth method`,
      );
    if (auth === 'public')
      throw new OpsError(
        'state',
        'a public client has no credentials to rotate',
      );
    let clientSecret: string | undefined;
    if (auth === 'jwt') {
      const jwks = parseJwks(input.jwks);
      await tx.query(
        `update as_oauth_client set jwks = $2, "updatedAt" = now() where "clientId" = $1`,
        [input.clientId, JSON.stringify(jwks)],
      );
    } else {
      if (input.jwks !== undefined)
        throw new OpsError('invalid', 'jwks is only for a "jwt" client');
      clientSecret = newSecret();
      await tx.query(
        `update as_oauth_client set "clientSecret" = $2, "updatedAt" = now() where "clientId" = $1`,
        [input.clientId, hashClientSecret(clientSecret)],
      );
    }
    await writeAudit(tx, ctx.actor, {
      action: 'client.rotate',
      channelId: profile.channel_id,
      clientId: input.clientId,
      detail: { auth },
    });
    return {
      clientId: input.clientId,
      auth,
      ...(clientSecret ? { clientSecret } : {}),
    };
  });
}

type Transition = {
  action: 'client.suspend' | 'client.reactivate' | 'client.revoke';
  from: readonly ClientProfileStatus[];
  to: 'active' | 'suspended' | 'revoked';
};

async function transition(
  ctx: OpsContext,
  clientId: string,
  { action, from, to }: Transition,
): Promise<{ clientId: string; status: typeof to }> {
  return inTransaction(ctx, async (tx) => {
    const profile = await lockProfile(tx, clientId);
    if (!from.includes(profile.status))
      throw new OpsError(
        'state',
        `cannot ${action.slice('client.'.length)} client "${clientId}": it is ${
          profile.status
        }`,
      );
    if (to === 'active') {
      const { rows } = await tx.query<{ status: string }>(
        `select status from channels where id = $1`,
        [profile.channel_id],
      );
      if (rows[0]?.status === 'revoked')
        throw new OpsError(
          'state',
          `the channel of client "${clientId}" is revoked`,
        );
    }
    await setClientState(tx, clientId, to);
    await writeAudit(tx, ctx.actor, {
      action,
      channelId: profile.channel_id,
      clientId,
      detail: { from: profile.status },
    });
    return { clientId, status: to };
  });
}

/** `active` (or `pending`) → `suspended`: the AS refuses the client at once; grants are kept. */
export const suspendClient = (ctx: OpsContext, input: { clientId: string }) =>
  transition(ctx, input.clientId, {
    action: 'client.suspend',
    from: ['active', 'pending'],
    to: 'suspended',
  });

/** `suspended` → `active`. A revoked client stays revoked. */
export const reactivateClient = (
  ctx: OpsContext,
  input: { clientId: string },
) =>
  transition(ctx, input.clientId, {
    action: 'client.reactivate',
    from: ['suspended'],
    to: 'active',
  });

/** Final: profile `revoked`, AS client disabled, refresh and access tokens deleted. */
export const revokeClient = (ctx: OpsContext, input: { clientId: string }) =>
  transition(ctx, input.clientId, {
    action: 'client.revoke',
    from: ['active', 'pending', 'suspended'],
    to: 'revoked',
  });

export type ClassifyInput = {
  clientId: string;
  kind?: ClientProfileKind;
  displayName?: string;
  /** A person id, or `null` to clear the owner. */
  ownerPersonId?: number | null;
  contactEmail?: string;
  description?: string;
};

/**
 * Changes what the platform knows about an existing client: its kind, display name, owner (and
 * contact and description). Works on a default profile the authorization server wrote for a
 * metadata-document or dynamically registered client. It never changes the channel, the
 * authorization-server row or the client's state.
 */
export async function classifyClient(
  ctx: OpsContext,
  input: ClassifyInput,
): Promise<{ clientId: string; kind: ClientProfileKind; displayName: string }> {
  if (
    input.kind !== undefined &&
    !(CLIENT_PROFILE_KINDS as readonly string[]).includes(input.kind)
  )
    throw new OpsError(
      'invalid',
      `kind must be one of ${CLIENT_PROFILE_KINDS.join(', ')}`,
    );
  const displayName =
    input.displayName === undefined
      ? undefined
      : validateDisplayName(input.displayName);
  if (
    input.kind === undefined &&
    displayName === undefined &&
    input.ownerPersonId === undefined &&
    input.contactEmail === undefined &&
    input.description === undefined
  )
    throw new OpsError('invalid', 'nothing to change');
  return inTransaction(ctx, async (tx) => {
    const profile = await lockProfile(tx, input.clientId);
    if (profile.status === 'revoked')
      throw new OpsError('state', `client "${input.clientId}" is revoked`);
    if (input.ownerPersonId != null)
      await requirePerson(tx, input.ownerPersonId);
    const { rows: before } = await tx.query<{ owner_person_id: number | null }>(
      `select owner_person_id from client_profiles where client_id = $1`,
      [input.clientId],
    );
    const owner =
      input.ownerPersonId === undefined
        ? before[0]!.owner_person_id
        : input.ownerPersonId;
    const next = {
      kind: input.kind ?? profile.kind,
      displayName: displayName ?? profile.display_name,
    };
    await tx.query(
      `update client_profiles
          set kind = $2, display_name = $3, owner_person_id = $4,
              contact_email = coalesce($5, contact_email), description = coalesce($6, description),
              updated_at = now()
        where client_id = $1`,
      [
        input.clientId,
        next.kind,
        next.displayName,
        owner,
        input.contactEmail ?? null,
        input.description ?? null,
      ],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'client.classify',
      channelId: profile.channel_id,
      clientId: input.clientId,
      detail: {
        kind: { from: profile.kind, to: next.kind },
        displayName: { from: profile.display_name, to: next.displayName },
        ownerPersonId: { from: before[0]!.owner_person_id, to: owner },
      },
    });
    return { clientId: input.clientId, ...next };
  });
}

export type UpdateScopesResult = {
  clientId: string;
  changed: boolean;
  scopes: string[];
  added: string[];
  removed: string[];
  /** Grants whose ceiling does not hold an asked scope yet, with the list to set on each. */
  ceilings: { channel: string; scopes: string[] }[];
  /** Asked scopes that no resource linked to the client accepts now. */
  unusable: string[];
};

type ClientGrant = { channel: string; channelId: string; ceiling: string[] };

/** The client's grants that still count (any status but `revoked`), locked. */
async function lockClientGrants(
  tx: Tx,
  clientId: string,
): Promise<ClientGrant[]> {
  const { rows } = await tx.query<ClientGrant>(
    `select ch.slug as channel, ch.id as "channelId", g.scope_ceiling as ceiling
       from channel_client_grants g join channels ch on ch.id = g.channel_id
      where g.client_id = $1 and g.status <> 'revoked'
      order by ch.slug
        for update of g`,
    [clientId],
  );
  return rows;
}

const inVocabularyOrder = (scopes: ReadonlySet<string>): string[] =>
  (AUTH_SERVER_SCOPES as readonly string[]).filter((s) => scopes.has(s));

/**
 * Adds scopes to, or removes them from, a client registered through ops. Grant ceilings are not
 * changed here: a channel widens or narrows its own with `grant update-ceiling`. A scope still in
 * a ceiling is not removed, so a ceiling never becomes wider than its client.
 */
export async function updateClientScopes(
  ctx: OpsContext,
  input: {
    clientId: string;
    add?: readonly string[];
    remove?: readonly string[];
    /** `spaces:create` is added only when this says so. */
    allowSpacesCreate?: boolean;
  },
): Promise<UpdateScopesResult> {
  const remove = [...new Set(input.remove ?? [])];
  requireKnownScopes(remove);
  const add = input.add?.length ? validateScopes(input.add) : [];
  const asked = [...new Set(input.add ?? [])];
  if (!add.length && !remove.length)
    throw new OpsError(
      'invalid',
      'nothing to change: give --add-scope or --remove-scope',
    );
  const both = asked.filter((scope) => remove.includes(scope));
  if (both.length)
    throw new OpsError('invalid', `both added and removed: ${both.join(', ')}`);
  if (asked.includes('spaces:create') && !input.allowSpacesCreate)
    throw new OpsError(
      'invalid',
      'spaces:create lets an app prepare new Spaces: add --allow-spaces-create if that is meant',
    );
  for (const scope of ['spaces:read', 'offline_access'])
    if (remove.includes(scope))
      throw new OpsError(
        'invalid',
        `${scope} cannot be removed: every client needs it (use "client revoke" to end a client)`,
      );

  return inTransaction(ctx, async (tx) => {
    const profile = await lockProfile(tx, input.clientId);
    if (profile.status === 'revoked')
      throw new OpsError('state', `client "${input.clientId}" is revoked`);
    const { rows } = await tx.query<{
      scopes: string[] | null;
      registration: string | null;
      discovered: boolean;
    }>(
      `select scopes, metadata->>'registration' as registration,
              "clientDiscoveryId" is not null as discovered
         from as_oauth_client where "clientId" = $1 for no key update`,
      // Not "for update": linking a client to a resource (grant approve) takes a key share on
      // this row while holding the grant row, which this command locks next.
      [input.clientId],
    );
    const row = rows[0];
    if (!row)
      throw new OpsError(
        'not_found',
        `no authorization-server client "${input.clientId}"`,
      );
    // The library writes (and rewrites) the rows of clients that registered themselves.
    if (row.registration !== REGISTERED_CLIENT_MARKER || row.discovered)
      throw new OpsError(
        'state',
        `client "${input.clientId}" registered itself: its scopes are not set by hand`,
      );
    // A row with no list may ask for the whole vocabulary.
    const current = row.scopes ?? [...AUTH_SERVER_SCOPES];
    const next = new Set([...current, ...add]);
    for (const scope of remove) next.delete(scope);
    const added = inVocabularyOrder(next).filter((s) => !current.includes(s));
    const removed = current.filter((s) => !next.has(s));
    // A hand-set row can hold a scope outside the vocabulary: it is left where it is.
    const scopes = [
      ...inVocabularyOrder(next),
      ...current.filter(
        (s) => !(AUTH_SERVER_SCOPES as readonly string[]).includes(s),
      ),
    ];

    const grants = await lockClientGrants(tx, input.clientId);
    const holding = grants.filter((grant) =>
      removed.some((scope) => grant.ceiling.includes(scope)),
    );
    if (holding.length)
      throw new OpsError(
        'state',
        `still in the ceiling of ${
          holding.length
        } grant(s); narrow them first:\n${holding
          .map((grant) =>
            ceilingCommand(
              grant.channel,
              input.clientId,
              grant.ceiling.filter((s) => !removed.includes(s)),
            ),
          )
          .join('\n')}`,
      );

    // The API is served on the client's own channel only, so another channel's grant can use what
    // an MCP URL accepts and nothing more.
    const mcp: readonly string[] = [...MCP_READ_SCOPES, ...MCP_WRITE_SCOPES];
    const ceilings = grants.flatMap((grant) => {
      const usable =
        grant.channelId === profile.channel_id
          ? add
          : add.filter((s) => mcp.includes(s));
      return usable.some((s) => !grant.ceiling.includes(s))
        ? [
            {
              channel: grant.channel,
              scopes: inVocabularyOrder(new Set([...grant.ceiling, ...usable])),
            },
          ]
        : [];
    });
    const { rows: accepted } = await tx.query<{ scope: string }>(
      `select distinct s.scope
         from as_oauth_client_resource l
         join as_oauth_resource r on r.identifier = l."resourceId"
        cross join lateral jsonb_array_elements_text(
          case when jsonb_typeof(r."allowedScopes") = 'array' then r."allowedScopes" else '[]'::jsonb end
        ) as s(scope)
        where l."clientId" = $1 and r.disabled is not true`,
      [input.clientId],
    );
    const unusable = asked.filter(
      (scope) => !accepted.some((a) => a.scope === scope),
    );

    const changed = added.length > 0 || removed.length > 0;
    if (changed) {
      await tx.query(
        `update as_oauth_client set scopes = $2::jsonb, "updatedAt" = now() where "clientId" = $1`,
        [input.clientId, JSON.stringify(scopes)],
      );
      await writeAudit(tx, ctx.actor, {
        action: 'client.scopes',
        channelId: profile.channel_id,
        clientId: input.clientId,
        detail: { from: current, to: scopes },
      });
    }
    return {
      clientId: input.clientId,
      changed,
      scopes,
      added,
      removed,
      ceilings,
      unusable,
    };
  });
}

/** The command that sets a grant's ceiling, ready to copy. */
export const ceilingCommand = (
  channel: string,
  clientId: string,
  scopes: readonly string[],
): string =>
  `  grant update-ceiling --channel ${channel} --client-id ${clientId} ${scopes
    .map((scope) => `--scope ${scope}`)
    .join(' ')}`;

export type UpdateOriginsResult = {
  clientId: string;
  changed: boolean;
  origins: string[];
  /** Asked to remove but not there. */
  notFound: string[];
};

/**
 * Changes the browser origins the operation approval page may answer to. Read at each page load;
 * consents, tokens and grants do not depend on it.
 */
export async function updateClientOrigins(
  ctx: OpsContext,
  input: {
    clientId: string;
    add?: readonly string[];
    remove?: readonly string[];
  },
): Promise<UpdateOriginsResult> {
  const add = validateOrigins(input.add);
  const remove = [...new Set(input.remove ?? [])];
  if (!add.length && !remove.length)
    throw new OpsError(
      'invalid',
      'nothing to change: give --add-origin or --remove-origin',
    );
  const both = add.filter((origin) => remove.includes(origin));
  if (both.length)
    throw new OpsError('invalid', `both added and removed: ${both.join(', ')}`);

  return inTransaction(ctx, async (tx) => {
    const profile = await lockProfile(tx, input.clientId);
    if (profile.status === 'revoked')
      throw new OpsError('state', `client "${input.clientId}" is revoked`);
    const { rows } = await tx.query<{ origins: string[] | null }>(
      `select allowed_origins as origins from client_profiles where client_id = $1`,
      [input.clientId],
    );
    const current = rows[0]!.origins ?? [];
    const kept = current.filter((origin) => !remove.includes(origin));
    const origins = validateOrigins([...kept, ...add]);
    const notFound = remove.filter((origin) => !current.includes(origin));
    const changed =
      origins.length !== current.length ||
      origins.some((origin) => !current.includes(origin));
    if (changed) {
      await tx.query(
        `update client_profiles set allowed_origins = $2::text[], updated_at = now() where client_id = $1`,
        [input.clientId, origins],
      );
      await writeAudit(tx, ctx.actor, {
        action: 'client.origins',
        channelId: profile.channel_id,
        clientId: input.clientId,
        detail: { from: current, to: origins },
      });
    }
    return { clientId: input.clientId, changed, origins, notFound };
  });
}
