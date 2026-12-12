import { createAuthDbPool, type AuthDbPool } from './db';

/**
 * Whether a protected resource is registered on the authorization server and enabled: for a
 * channel's MCP URL (`/mcp/<slug>`) this row is the channel's "MCP on" switch (#2781 PR 4). Read on
 * every request, never cached. The resource side asks this package rather than reading the
 * authorization server's tables itself, so the two can be split later (an HTTP answer then).
 */
export async function isResourceEnabled(
  db: Pick<AuthDbPool, 'query'>,
  identifier: string,
): Promise<boolean> {
  const { rows } = await db.query(
    `select 1 from as_oauth_resource where identifier = $1 and disabled is not true limit 1`,
    [identifier],
  );
  return rows.length > 0;
}

/**
 * A reader for a resource server in the same app: one small pool, opened on first use, unless the
 * authorization server's own pool is passed (the same database, the same instance).
 */
export function createResourceStatusReader(
  databaseUrl: string,
  existingPool: () => Pick<AuthDbPool, 'query'> | undefined = () => undefined,
) {
  let pool: AuthDbPool | undefined;
  return (identifier: string) =>
    isResourceEnabled(
      existingPool() ?? (pool ??= createAuthDbPool(databaseUrl)),
      identifier,
    );
}
