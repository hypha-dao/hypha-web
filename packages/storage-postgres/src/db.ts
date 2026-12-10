import { neonConfig, Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { WebSocket } from 'ws';
import { schema } from './schema';
import { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import invariant from 'tiny-invariant';

type Database = NeonHttpDatabase<typeof schema>;

/** The Neon driver settings a connection string needs: a local proxy, or Neon over WebSocket. */
type DriverKind = 'local' | 'neon';
const driverKind = (connectionString: string): DriverKind => {
  // The host only: a password or database name may contain the word.
  let host = '';
  try {
    host = new URL(connectionString).hostname;
  } catch {
    // Not a URL: the driver refuses it itself.
  }
  return host.includes('localhost') ? 'local' : 'neon';
};

/**
 * Writes the driver's settings, which are global to the process (`neonConfig`). Only the app
 * database's connection string sets them; a channel source must need the same ones
 * (`createDatabase`).
 */
function configureDriver(connectionString: string) {
  if (driverKind(connectionString) === 'local') {
    neonConfig.wsProxy = (host) => `${host}:5433/v1`;
    neonConfig.useSecureWebSocket = false;
    neonConfig.pipelineTLS = false;
    neonConfig.pipelineConnect = false;
  } else {
    neonConfig.webSocketConstructor = WebSocket;
    neonConfig.poolQueryViaFetch = true;
  }
}

function appConnectionString() {
  return process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL;
}

function createDb() {
  const connectionString = appConnectionString();

  invariant(
    connectionString,
    'db connectionString (BRANCH_DB_URL or DEFAULT_DB_URL) is not set',
  );

  configureDriver(connectionString);
  const pool = new Pool({ connectionString });
  return drizzle(pool, { schema });
}

/**
 * A database of the same shape as `db` on another connection string (#2781 PR 4): a channel's
 * own source. The caller owns it and closes it with `close()`; `max` keeps the pool small (many
 * channels can be open on one server instance).
 */
export function createDatabase(
  connectionString: string,
  options: { max: number; onError?: (error: Error) => void },
): { database: AppDatabase; close: () => Promise<void> } {
  // The driver settings are global: a source that needs other settings than the app database
  // would change them for every pool in the process. Refuse it instead (the caller fails closed).
  const app = appConnectionString();
  invariant(
    app,
    'db connectionString (BRANCH_DB_URL or DEFAULT_DB_URL) is not set',
  );
  if (driverKind(connectionString) !== driverKind(app))
    throw new Error(
      'channel source needs other driver settings than the app database',
    );
  configureDriver(app);
  const pool = new Pool({ connectionString, max: options.max });
  // An idle connection dropped by the remote end is emitted as 'error': without a listener it
  // would end the process (every channel, Hypha included).
  pool.on('error', (error: Error) => options.onError?.(error));
  return { database: drizzle(pool, { schema }), close: () => pool.end() };
}

type AppDatabase = ReturnType<typeof createDb>;

let cached: AppDatabase | undefined;

function getAppDatabase(): AppDatabase {
  if (!cached) cached = createDb();
  return cached;
}

/**
 * Do not connect at import time. Route modules import this package through
 * `@hypha-platform/core/server`, and a missing URL used to throw before the
 * handler could return a 500. Callers then looked the same as "no profile".
 */
export const db: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, prop) {
    const instance = getAppDatabase();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export type { AppDatabase, Database };
