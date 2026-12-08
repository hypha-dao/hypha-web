import { neonConfig, Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { WebSocket } from 'ws';
import { schema } from './schema';
import { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import invariant from 'tiny-invariant';

type Database = NeonHttpDatabase<typeof schema>;

function configureDriver(connectionString: string) {
  if (connectionString.includes('localhost')) {
    neonConfig.wsProxy = (host) => `${host}:5433/v1`;
    neonConfig.useSecureWebSocket = false;
    neonConfig.pipelineTLS = false;
    neonConfig.pipelineConnect = false;
  } else {
    neonConfig.webSocketConstructor = WebSocket;
    neonConfig.poolQueryViaFetch = true;
  }
}

function createDb() {
  const connectionString =
    process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL;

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
  options: { max: number },
): { database: AppDatabase; close: () => Promise<void> } {
  configureDriver(connectionString);
  const pool = new Pool({ connectionString, max: options.max });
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
