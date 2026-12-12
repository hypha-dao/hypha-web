import { createAuthDbPool, type AuthDbPool } from './db';
import {
  AUTH_SERVER_SCOPES,
  allowedScopesForResource,
  scopesForClientKind,
} from './config';

/**
 * The scopes an app can finally be granted on a channel: what its kind of client may carry, what
 * its own registration lists, what every resource of the request accepts (the MCP write switch
 * included) and what the channel's grant allows. One rule for the consent page, the approval check
 * and the resource side's write check, so a scope is never offered (or asked for) that the
 * authorization server would not issue. It only decides what to offer and what to say: the
 * issuance itself still enforces every limit.
 *
 * `clientScopes` null means the registration lists none, so it does not limit.
 */
export function grantableScopes(input: {
  kind: 'registered' | 'cimd' | 'dcr';
  clientScopes: readonly string[] | null;
  resources: readonly string[];
  ceiling: readonly string[];
  mcpWritesEnabled: boolean;
}): string[] {
  const kindAllows = scopesForClientKind(input.kind);
  return AUTH_SERVER_SCOPES.filter(
    (scope) =>
      kindAllows.includes(scope) &&
      (input.clientScopes === null || input.clientScopes.includes(scope)) &&
      input.resources.every((resource) =>
        allowedScopesForResource(resource, {
          mcpWritesEnabled: input.mcpWritesEnabled,
        }).includes(scope),
      ) &&
      input.ceiling.includes(scope),
  );
}

/** The client's stored kind marker and registered scopes, for `grantableScopes`. */
export async function readGrantableScopes(
  db: Pick<AuthDbPool, 'query'>,
  input: {
    clientId: string;
    resources: readonly string[];
    ceiling: readonly string[];
    mcpWritesEnabled: boolean;
  },
  classify: (stored: {
    clientDiscoveryId?: unknown;
    registration?: unknown;
  }) => 'registered' | 'cimd' | 'dcr',
): Promise<string[]> {
  const { rows } = await db.query(
    `select "clientDiscoveryId", metadata->>'registration' as registration, scopes
       from as_oauth_client where "clientId" = $1 limit 1`,
    [input.clientId],
  );
  const row = rows[0];
  // Fail closed: an unknown client can be granted nothing.
  if (!row) return [];
  return grantableScopes({
    kind: classify({
      clientDiscoveryId: row.clientDiscoveryId,
      registration: row.registration,
    }),
    clientScopes: Array.isArray(row.scopes) ? (row.scopes as string[]) : null,
    resources: input.resources,
    ceiling: input.ceiling,
    mcpWritesEnabled: input.mcpWritesEnabled,
  });
}

/**
 * A reader for the resource side, in the same app: one small pool, opened on first use, unless the
 * authorization server's own pool is passed. Asked only when a scope is missing, never on a normal
 * request.
 */
export function createGrantableScopesReader(
  databaseUrl: string,
  mcpWritesEnabled: boolean,
  classify: Parameters<typeof readGrantableScopes>[2],
  existingPool: () => Pick<AuthDbPool, 'query'> | undefined = () => undefined,
) {
  let pool: AuthDbPool | undefined;
  return (input: {
    clientId: string;
    resource: string;
    ceiling: readonly string[];
  }) =>
    readGrantableScopes(
      existingPool() ?? (pool ??= createAuthDbPool(databaseUrl)),
      {
        clientId: input.clientId,
        resources: [input.resource],
        ceiling: input.ceiling,
        mcpWritesEnabled,
      },
      classify,
    );
}
