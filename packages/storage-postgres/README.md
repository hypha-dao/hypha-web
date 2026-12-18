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
as `CREATE INDEX CONCURRENTLY`.

## Migration ordering

Drizzle orders migrations by `when` in `migrations/meta/_journal.json`, not by file name or number.
It applies only the entries whose `when` is later than the newest one the database has recorded,
skips the rest, and still reports success. On 2026-12-18 that took production down (#3066).

- When two open PRs both add a migration, whoever merges **second** renumbers theirs to the next
  free `idx` (journal entry, `.sql` file and `meta` snapshot) and sets `when` above the newest on
  `main`.
- When resolving a `_journal.json` conflict, never insert an entry above one that is already on
  `main`. Renumber instead.
- Use `Date.now()` for `when` (what `drizzle-kit generate` does), or the newest on `main` plus 1 if
  that one is in the future. No round hand-picked values.
- Never edit a merged journal entry. To fix a skipped one, add a new idempotent migration, as
  #3065 did, and map the skipped tag to it in `REPLACED` in
  `.github/scripts/check-applied-migrations.mjs`.
- Editing the SQL of a merged migration changes new databases only: a database that applied it does
  not run it again. The check warns about it.

`.github/scripts/check-migration-order.mjs` enforces the order on each PR and in the merge queue.
To run it yourself, commit (it reads committed files), rebase on the latest `main`, then run from the
repository root:

```bash
node .github/scripts/check-migration-order.mjs origin/main
```

After `migrate`, the deploy workflows also run
`.github/scripts/check-applied-migrations.mjs`, which stops the deploy, before the build, when a
journal entry was never recorded in the database.
