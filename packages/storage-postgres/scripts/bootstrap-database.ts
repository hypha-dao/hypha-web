/**
 * Creates what the migrations assume and do not create themselves (#2782): the
 * `authenticated` and `anonymous` roles, and `auth.user_id()` from the
 * `pg_session_jwt` extension. Run it once on a new database, before `migrate`.
 * Safe to run again: what already exists is left as it is.
 *
 * Usage:
 *   pnpm run db:bootstrap                # a database that offers pg_session_jwt (Neon)
 *   pnpm run db:bootstrap --local-stub   # plain Postgres (CI, local): stand-in auth.user_id()
 *
 * Requires BRANCH_DB_URL or DEFAULT_DB_URL, read the same way as `migrate`.
 * No table grants and no key set (JWKS) registration: those belong to the setup
 * of a database that users reach with a login token.
 */
import { Client } from 'pg';

const ROLES = ['authenticated', 'anonymous'] as const;

/** The stand-in never identifies anyone, so no row-level policy can match it. */
const STUB_FUNCTION = `
  CREATE FUNCTION auth.user_id() RETURNS text
  LANGUAGE sql STABLE AS 'SELECT NULL::text'
`;

async function main() {
  try {
    // As drizzle-kit does; variables that are already set win.
    process.loadEnvFile('.env');
  } catch {
    // No env file.
  }
  const url = process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL;
  if (!url)
    throw new Error(
      'db connectionString (BRANCH_DB_URL or DEFAULT_DB_URL) is not set',
    );
  const localStub = process.argv.includes('--local-stub');

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    // The host and database only, so that the target can be checked.
    console.log(`Bootstrapping ${client.database} on ${client.host}`);
    await client.query('BEGIN');
    // Printed after the commit: a failure leaves nothing behind.
    const done: string[] = [];

    for (const role of ROLES) {
      const { rowCount } = await client.query(
        'SELECT 1 FROM pg_roles WHERE rolname = $1',
        [role],
      );
      if (rowCount) {
        done.push(`role ${role}: exists`);
        continue;
      }
      // No password: such a role can only be reached through a login token.
      await client.query(`CREATE ROLE ${role} LOGIN`);
      done.push(`role ${role}: created`);
    }

    if (localStub) {
      const available = await client.query(
        `SELECT 1 FROM pg_available_extensions WHERE name = 'pg_session_jwt'`,
      );
      if (available.rowCount)
        throw new Error(
          'this server offers pg_session_jwt: run without --local-stub',
        );
      const existing = await client.query(
        `SELECT to_regprocedure('auth.user_id()') IS NOT NULL AS present`,
      );
      if (existing.rows[0].present) {
        done.push('auth.user_id(): exists');
      } else {
        await client.query('CREATE SCHEMA IF NOT EXISTS auth');
        await client.query(STUB_FUNCTION);
        done.push('auth.user_id(): local stand-in created');
      }
    } else {
      await client.query('CREATE EXTENSION IF NOT EXISTS pg_session_jwt');
      done.push('extension pg_session_jwt: present');
    }

    await client.query('COMMIT');
    console.log(done.join('\n'));
  } finally {
    // An open transaction is rolled back when the connection closes.
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
