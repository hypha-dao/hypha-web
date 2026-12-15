# storage-postgres

Drizzle schema and migrations for the platform database.

## Bringing up a new, empty database

Set `DEFAULT_DB_URL` to the database's direct (not pooled) connection string, as its owner.
`BRANCH_DB_URL` wins over it when set, so make sure it is empty. An `.env` file in this folder is
read too; variables already set in the shell win.

```bash
cd packages/storage-postgres
pnpm run db:bootstrap              # Neon: creates the roles and installs pg_session_jwt
pnpm run db:bootstrap --local-stub # plain Postgres instead (CI, local): stand-in auth.user_id()
pnpm run migrate
```

Both steps are safe to run again. `db:bootstrap` prints the host and database it acts on. It gives
the roles no table access and registers no key set (JWKS); a database that users reach with a login
token needs both.

The app connects with the Neon serverless driver, so plain Postgres also needs a local WebSocket
proxy (`src/db.ts`).

## Migrations

CI applies every migration to an empty database (`.github/workflows/check-migrations.yml`), so a
migration must not rely on existing rows or use a statement that cannot run in a transaction, such
as `CREATE INDEX CONCURRENTLY`. The runner applies the journal entries newer than the last applied
one, so editing an applied migration changes new databases only.
