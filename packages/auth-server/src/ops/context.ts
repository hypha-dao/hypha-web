import type { PoolClient } from 'pg';
import type { AuthDbPool } from '../db';
import type { Keyrings } from '@hypha-platform/core/secrets/server';

/**
 * What every ops command needs. The commands never read the process environment themselves: the
 * entry point builds this once, a test builds its own.
 */
export type OpsContext = {
  /** The database the person named. Never a connection string taken from anywhere else. */
  pool: AuthDbPool;
  /** Who acts, for the audit trail (1-255 characters). */
  actor: string;
  /** Encryption keys by tier (`app`, `ops`). A tier without a key cannot encrypt or decrypt. */
  keyrings: Keyrings;
  /** `false`: a channel's own database that is not on this computer is not opened (no `--yes`). */
  remoteAllowed?: boolean;
  /** For `env:` secret references. */
  env: Record<string, string | undefined>;
  /**
   * The Hypha channel's MCP resource identifiers (the default links of an `mcp_host` client on
   * Hypha); their origin is the MCP host every channel's resource `<origin>/mcp/<slug>` uses.
   */
  mcpResources: readonly string[];
  /**
   * `MCP_WRITES_ENABLED`, for the allowed scopes of a channel resource row the script creates.
   * Off unless set; the server's start-up sync brings every channel row in line either way.
   */
  mcpWritesEnabled?: boolean;
  /**
   * Test seam: runs inside every command's transaction after its last statement and before the
   * commit. A test throws here to prove a failure leaves nothing behind.
   */
  beforeCommit?: () => void | Promise<void>;
};

export type Tx = PoolClient;

export type OpsErrorCode =
  /** The thing named does not exist. */
  | 'not_found'
  /** The input is malformed or outside a closed list. */
  | 'invalid'
  /** It already exists. */
  | 'conflict'
  /** The state does not allow the command (for example reactivating a revoked client). */
  | 'state'
  /** Refused on purpose (the Hypha channel). */
  | 'forbidden';

/** An expected refusal: the message is safe to print (it never holds a secret). */
export class OpsError extends Error {
  constructor(readonly code: OpsErrorCode, message: string) {
    super(message);
    this.name = 'OpsError';
  }
}

/** One transaction per command: everything it wrote, or nothing. */
export async function inTransaction<T>(
  ctx: OpsContext,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const tx = await ctx.pool.connect();
  try {
    await tx.query('begin');
    const result = await fn(tx);
    await ctx.beforeCommit?.();
    await tx.query('commit');
    return result;
  } catch (error) {
    await tx.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    tx.release();
  }
}

/** Postgres unique violation. */
export const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: string }).code === '23505';
