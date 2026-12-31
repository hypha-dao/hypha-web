# @hypha-platform/auth-server

An OAuth 2.1 authorization server (Better Auth) that lets third-party apps and AI hosts act for a
Hypha person with that person's consent. It signs people in with their existing Privy session,
issues short-lived access tokens (JWT, signed with a key set it publishes), and verifies them for
resource servers. It is off unless configured and, in a non-production Vercel environment, refuses to start.

It runs inside `apps/web` but is served on its **own host** (the issuer), never on the main host.
Requests on any other host get a plain 404.

## Environment variables

Names and meaning only; see `apps/web/.env.template` for the full comments.

| Variable                         | Meaning                                                                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SERVER_ENABLED`            | `true` turns the server on. Anything else: every route answers 404.                                                                                                    |
| `AUTH_SERVER_ISSUER`             | Path-less issuer URL on its own host (`http://auth.localhost:3000` locally).                                                                                           |
| `AUTH_SERVER_SECRET`             | At least 32 random characters, dedicated to this server. Signs cookies and protects the stored signing keys; rotating it invalidates them.                             |
| `AUTH_SERVER_ALLOWED_PERSON_IDS` | Comma-separated person ids (Privy user ids) allowed to connect apps. Empty allows nobody.                                                                              |
| `AUTH_SERVER_RESOURCES`          | Comma-separated resource indicators (RFC 8707) tokens may be issued for.                                                                                               |
| `AUTH_SERVER_CORS_ORIGINS`       | Comma-separated exact browser origins allowed to call the token (and, if on, registration) endpoints cross-origin. Default empty.                                      |
| `AUTH_SERVER_DCR_ENABLED`        | `true` enables restricted dynamic client registration. Otherwise the register path is 404 and the metadata does not advertise it.                                      |
| `MCP_WRITES_ENABLED`             | `true` lets the MCP resources accept the write scopes (signals, quests, Compass, Pipeline). Otherwise they are not offered or issued, and the next refresh drops them. |

It also reads the app's existing database and Privy settings. Its own tables come from migration `0103_auth_server.sql` (all prefixed `as_`); channels, client profiles, grants and the ops audit come from later migrations.

## Endpoints

All under `/api/auth` on the issuer host, plus the discovery document.

- `GET /.well-known/oauth-authorization-server`: server metadata.
- `GET /api/auth/jwks.json`: the public key set.
- `GET|POST /api/auth/oauth2/authorize`, `POST /oauth2/consent`, `POST /oauth2/continue`: the authorization-code flow (PKCE).
- `POST /api/auth/oauth2/token`, `POST /oauth2/revoke`. A token is handed out only while the person
  still has the app connected (a consent record exists); one issued while the app is being
  disconnected is refused and its rows are deleted.
- `POST /api/auth/oauth2/register`: only when `AUTH_SERVER_DCR_ENABLED=true`.
- `POST /api/auth/connected-apps/spaces`, `POST /api/auth/connected-apps/disconnect`: the
  connected-apps page's actions on the signed-in person's own apps (same-origin JSON, the account the
  page showed, the allowlist). The page names an app by its consent record id, never by its client id.
- `GET /api/auth/error`: plain-text error page.

Login and consent pages live at `/auth/login` and `/auth/consent`. The connected-apps page,
`/auth/apps`, lists the person's apps (what each may do, in which spaces, when it was last active)
and lets them change an app's spaces (applied at the app's next token, within the 10-minute
access-token life) or disconnect it (refresh stops at once; an access token already issued lasts
at most 10 minutes). Signing in from it uses `/auth/login?next=/auth/apps`. Everything else the
library ships (client management, userinfo, introspection, session listing) is blocked.

## Resources

A resource is the API (`/api/v2`) or a channel's MCP URL (`/mcp/<channel slug>`; the older `/mcp` is Hypha's). The server issues tokens only for resources it has a row for (`as_oauth_resource`): the entries of `AUTH_SERVER_RESOURCES`, `/mcp/hypha` next to a listed `/mcp`, and the rows the ops script creates for other channels. Each kind accepts its own scopes (`allowedScopesForResource` in `src/config.ts`):

- **MCP URL:** `spaces:read` and `offline_access`, plus the write scopes while `MCP_WRITES_ENABLED` is `true`.
- **API:** `spaces:read`, `spaces:create` and `offline_access`.

The library applies the list at token time and at every refresh, and the consent page offers only those scopes.

## Clients and scopes

- **Metadata-document clients (CIMD):** the `client_id` is an HTTPS URL; the consent page shows the proven host.
- **Registered clients:** pre-approved by Hypha. A row counts as registered only when it is marked `metadata.registration = 'registered'`; a row with no marker and no metadata-document id is treated like a dynamically registered client (least trusted).
  Registered clients are database rows in `as_oauth_client` (environment data, not code), created with `client create` and changed with `client update-scopes` and `client update-origins` (see the ops script below). The row decides the exact redirect URIs, the scopes the client may ask for, how it authenticates, `requirePKCE = true`, `skipConsent = false` and the `registered` marker. A change to a row applies at the next authorization. Dynamic registration is separate and still accepts only https or loopback redirects.
- **Onboarding log lines:** one line per authorize, consent and token step: `[auth-server:onboarding] client_kind=... step=... error=... redirect_host=...`. Built from an allow-list (`onboardingLogLine` in `src/redact.ts`): no token, code, free text, full redirect URL or email.
- **Dynamically registered clients (optional):** anonymous public clients, capped, cleaned up after 7 days; the consent page shows the name as claimed, not proven.

Scopes: `spaces:read`, `signals:write`, `quests:write`, `compass:write`, `pipeline:write`,
`proposals:write` (the person's own proposal drafts),
`spaces:create` and `offline_access`. Every write scope starts unticked. The signals, quests, Compass,
Pipeline and proposal-draft scopes act in the spaces chosen under `spaces:read` (the same per-space
grant), so an approval of one without `spaces:read` is refused, and a first authorize request that asks
for one also asks for `spaces:read`.

`agreements:vote` is not offered (`RETIRED_SCOPES`): no route uses it, no resource accepts it, the
metadata does not name it and the ops script does not give it to a client. It stays in the vocabulary
because stored client rows and grant ceilings name it.

Each kind of client has its own scope list (`src/config.ts`): a registered client its row, a
metadata-document client `CIMD_ALLOWED_SCOPES` (not `spaces:create`), a dynamically registered client
`DCR_ALLOWED_SCOPES` (no write scope a resource accepts). The library stores one list on every client it
registers itself (`CLIENT_REGISTRATION_CEILING_SCOPES`, the union); dynamic registrations are narrowed to
their list when created, and the consent page offers and accepts only the scopes of the client's kind.

**A new scope and the clients that exist.** A metadata-document client's stored list is rewritten
with the current list when the library next fetches its metadata document (its cache expires); until then
it cannot ask for the scope. A registered client never gains a scope by itself: use
`client update-scopes`. In both cases the channel's grant for the app keeps its ceiling until
`grant update-ceiling` widens it.

The consent page names a loopback redirect (`127.0.0.1`, `localhost`, `[::1]`) as an app on the
person's own computer and never shows its port; an https redirect shows its host and a custom app
scheme its scheme. When the page is shown again for an app that is already connected (it asks for a
new scope), the space picker opens on the spaces the app has now, never on "all my spaces" by default.

The chosen spaces add access, they do not hide what is public: in any other space an app reads only what is
publicly listed or open, and never writes. The rule is the access policy in `packages/core/src/access/policy.ts`.

Access tokens carry `space_grants` (the chosen spaces) and `client_name` (the name the client
declared for itself, cleaned and capped at 120 characters, unverified). Access tokens last 10 minutes; refresh tokens
slide over 90 days. The approval link lasts 10 minutes, the authorization code 60 seconds.

## Language

The login and consent pages are translated (the `AuthServer` namespace in `packages/i18n`, 8 languages) but keep one path for everyone, with no `/<lang>/` prefix. The language comes from `?lang=` on the page, then a cookie (`hypha_as_lang`) that remembers it, then the browser's Accept-Language, then English. `?lang=` is read as a page setting only when the signed authorization query is still valid without it. The plain-text error page served at `/api/auth/error` is English only.

## Tests

Tests that need a database are skipped unless `AUTH_SERVER_TEST_DATABASE_URL` is set in the
**process environment**. Use a throwaway database that already has the app schema (with
`0103_auth_server.sql` applied); the suite seeds its own rows. Do not source an env
file with `&` in values into the shell.

```powershell
$env:AUTH_SERVER_TEST_DATABASE_URL = '<throwaway database url>'
pnpm --filter @hypha-platform/auth-server test
```

Without the variable, `pnpm test` runs the tests that need no database and skips the rest.

The core package's database tests use their own variables, each for its own throwaway database
(never one of the above, and never a shared, preview or production database). Apply the app
migrations to each of them first, as in the [storage-postgres README](../storage-postgres/README.md);
only the control-plane and bank claim tests build their own tables:

| Variable                                                                 | Used by                                                  | What it does to the database                                                                          |
| ------------------------------------------------------------------------ | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `CHANNEL_TEST_PLATFORM_DATABASE_URL`, `CHANNEL_TEST_SOURCE_DATABASE_URL` | two-database channel tests (app schema applied in both)  | Adds and removes its own rows                                                                         |
| `CHANNEL_TEST_SHARER_DATABASE_URL`, with the two above                   | the space list across channels, three databases          | Adds and removes its own rows                                                                         |
| `CONTROL_PLANE_TEST_DATABASE_URL`                                        | control-plane table test                                 | Drops and rebuilds the channel tables from the migrations it needs: use a database for this test only |
| `BANK_CLAIM_TEST_DATABASE_URL`                                           | bank confirmation claim test                             | Drops and recreates `bank_customers`: use a database for this test only                               |
| `RSVP_TEST_DATABASE_URL`                                                 | webinar RSVP test                                        | Empties the RSVP and referral code tables: use a database for this test only                          |
| `BRANCH_DB_URL` or `DEFAULT_DB_URL`                                      | the other database tests (the app's own database client) | Adds and removes its own rows                                                                         |

`pnpm turbo run test:integration` passes these through; no CI workflow sets them, so CI skips these tests.

On a local Postgres, the tests that use `BRANCH_DB_URL` or `DEFAULT_DB_URL` need the host `localhost`
in every database URL, and a websocket proxy on port 5433 (path `/v1`, such as Neon's `wsproxy`) in
front of that Postgres: the app's database client connects through it.

## Consent, disconnect and secrets

- **Consent is remembered** per client, channel and scope until the person disconnects the app. The library keeps one consent row per reference, and the reference is the channel of the request's resources (`channelOfResources`, the token check's rule), for every channel alike; the code and every token issued under that consent carry it. It is asked again only when a request needs a scope or a channel that was not approved yet. `skip_consent` cannot be set.
- **Disconnect is per channel:** on the connected-apps page (one tab per channel, hidden while there is one) Disconnect deletes the app's consent, tokens and Space choice on that channel only; its other channels keep working. Disconnecting its last channel removes everything of the pair. The channel's own grant for the app (`channel_client_grants`) is never changed by a person.
- **An app stays on its channel:** an app's own channel (`client_profiles.channel_id`) is set when it is registered and no tool changes it. Consent, tokens and Space choices are kept per channel, and a token's channel is worked out from its resources and that setting. To move an app, register a new one on the other channel; people approve it there.
- **After a disconnect** the refresh token stops working at once, but an access token already issued stays valid for up to its 10 minute lifetime. The allowlist (`AUTH_SERVER_ALLOWED_PERSON_IDS`) is checked on every request.
- **`AUTH_SERVER_SECRET`** also encrypts the stored signing key. Rotating it means clearing the `as_jwks` table, after which everyone signs in again.
- **Client address:** the per-address registration budget uses only Vercel's `x-vercel-forwarded-for` header, and only when `VERCEL` is set. Anywhere else every request counts as one address.
- **Registration budgets:** both the per-address and the server-wide hourly budgets are reserved in the database (`as_registration_slot`) under an advisory lock, so they are exact across instances and a concurrent burst cannot exceed them. Addresses are stored only as a hash and slots expire after an hour.
- **Approval is bound to the account shown:** the consent page sends the id of the account it displayed; an approval from a different session (for example after a sign-in in another tab) is refused with `account_changed` before anything is stored. The person is told to sign out first to switch accounts.

## Channel and client ops script

Channels (tenants), their clients and their data sources are managed with one script, `src/ops/cli.ts`
(functions in `src/ops/`, no HTTP surface). Each command is **one transaction** with its **audit row**
(`control_plane_audit`, append-only); after every command a read-only `reconcile` runs and prints drift.
Every request reads the channel, the grant and the source **again** (no cache), so channel, grant and source
commands act on the next request: a suspended channel or grant is refused at once (an access token already issued is
refused too, since the request checks the grant itself). `channel revoke` also disables its clients, deletes their
tokens and suspends its sources. A request reads the channel's **main** source (`--purpose main`, the default) of the
production environment. Client commands act on the authorization server at once: `rotate` replaces the credential, `suspend`
disables the client, `revoke` disables it and deletes its tokens. Access tokens already issued stay valid until they
expire (up to 10 minutes), as with a person disconnecting an app; a code exchange in flight at the moment of a
revoke is the same case.

```powershell
$env:OPS_DATABASE_URL = '<the database to act on>'      # required; no fallback to the app's own variables
npx tsx packages/auth-server/src/ops/cli.ts <command> [options]     # exact exit codes (`pnpm ops` flattens them to 1): 0 done, 1 refused, 2 drift, 3 source check failed, 64 usage, 77 forbidden
```

| Command                                                                               | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `channel create --slug --name [--owner-person-id]`                                    | A channel in `pending`. Clients may be created on it; nothing is served.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `channel rename --slug --to`                                                          | Only while `pending`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `channel onchain-votes --slug --set on\|off`                                          | Whether the channel's signal votes are also recorded on chain (the Signals contract). On by default; votes made while it is off are not recorded later. Audited as `channel.option`.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `channel activate --slug`                                                             | `pending` → `active`; needs at least one active `main` source (any environment) with an eligible reference: an `env:` name ending in `_DB_URL` or `_DATABASE_URL`, or an app-tier secret. That is all it checks: it cannot see whether the deployed app holds that variable or key. A source whose key the app never held, or no longer holds, passes activation and fails closed at request time (`keyring_missing`); if a key is removed from the app while its secrets are in use, putting it back fixes it.                                                                                                                                   |
| `channel suspend` / `reactivate --slug`                                               | Channel status only (clients untouched). Reactivate needs an active source.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `channel revoke --slug`                                                               | Final. Revokes its clients (as `client revoke`), suspends its sources, ends its shares and inclusions on both sides, keeps the data.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `client create --channel --kind --auth --name --redirect-uri ...`                     | The authorization-server client and its profile, together. See the table below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `client rotate --client-id [--jwks-file]`                                             | New secret (shown once) or new public key set. Works on a suspended client.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `client suspend` / `reactivate` / `revoke --client-id`                                | Profile and AS client together. Suspend keeps grants and tokens; revoke deletes tokens and is final.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `client update-scopes --client-id [--add-scope] [--remove-scope]`                     | Changes the scopes of a client registered through ops (not one that registered itself). Ceilings are not changed; the command prints the `grant update-ceiling` to run. A scope still in a ceiling is not removed. A connection holding a removed scope fails at its next refresh and is approved again. `spaces:create` needs `--allow-spaces-create`.                                                                                                                                                                                                                                                                                           |
| `client update-origins --client-id [--add-origin] [--remove-origin]`                  | The origins the operation approval page may answer to. Read at each page load; consents and tokens are not touched.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `resource disable` / `enable <identifier>`                                            | Switches one resource off or on: see "Turn it off".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `client classify --client-id [--kind] [--name] [--owner-person-id \| --clear-owner]`  | Kind, display name and owner of an existing profile (for example the default one written for a metadata-document client).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `share create` / `end --channel A --with B`                                           | A opens its Spaces to B, read only, or stops (`channel_shares`). Only A's row changes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `include add` / `remove --channel B --from A`                                         | B's apps show the Spaces A shares with it, or stop (`channel_inclusions`). Only B's row changes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `share list`                                                                          | Read-only. Both sides of every pair, and whether it is effective: both rows and both channels are active.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `add-source --channel --level (--secret-stdin \| --secret-env NAME) [--purpose main]` | A source row (always `active`) and its encrypted connection string. `--purpose` names what it is for (`main`, the one requests read, or e.g. `matrix`); one per channel, purpose and environment.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `source check --channel`                                                              | Reads the secret (audited), connects, reports ok or the failing stage.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `operation list --channel <slug>`                                                     | Read-only: app operations (#3010) that did not finish by themselves: sent and still open an hour past their 24 hours, checked before or not; on chain and not saved; or failed and still holding their slug. Exit 2 when there are any.                                                                                                                                                                                                                                                                                                                                                                                                           |
| `operation settle --channel <slug>`                                                   | Ends the ones that are not on chain or failed there and frees the slugs of failed ones. One that is on chain is left: the app's check or the approval page looks at it, and saves its Space if it is as approved. `--operation <id> --end-unsaved` gives up on that one, once final blocks say what it is, and keeps its on-chain id. Set `OPS_RPC_URL` to a Base endpoint with an account: the public one limits requests, and a day is searched in about 220 of them. When the chain stops answering, the next run goes on from there; when the command itself is stopped, the search of that operation starts again from the last saved block. |
| `operation recheck --channel <slug>`                                                  | Read-only: compares what operations saved in the last 7 days (`--days`) with final blocks of the chain. It does not read the Spaces as they are now. Exit 2 when one is not as expected.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `operation purge --channel <slug>`                                                    | Deletes ended operations and run-out reservations older than 90 days (`--older-than-days`, at least 7). Keeps confirmed ones, sent ones and any with an on-chain id. An idempotency key whose operation was deleted counts as new.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `reconcile`                                                                           | Read-only drift report (exit 2 when there is drift). Each finding says what to do: the script command that puts it right where one exists, otherwise what a person should check. It never repairs anything itself: drift only comes from hand edits or a bug, so each case is looked at.                                                                                                                                                                                                                                                                                                                                                          |

For a channel with its own database the operation commands open it with its stored secret, and that read is audited: so
`operation list` and `operation recheck` need `--yes` too when either database is not on this computer. The source must be
active, unless the channel is revoked. Two databases cannot commit as one: the audit row is stored first, so a row can name a change that was cut off,
and never the other way round. Run the command again to finish it.

**Client types** (`--auth`), all with grants `authorization_code` + `refresh_token` and PKCE required
(`client_credentials` stays off until the first logged-out v2 route):

| `--auth`      | Token endpoint auth   | Credential                                                  |
| ------------- | --------------------- | ----------------------------------------------------------- |
| `secret`      | `client_secret_basic` | 32 random bytes, printed once, stored as the library's hash |
| `secret-post` | `client_secret_post`  | same                                                        |
| `jwt`         | `private_key_jwt`     | the client's public key set (`--jwks-file`); no secret      |
| `public`      | `none`                | none (PKCE only)                                            |

`--kind` is the profile kind (`first_party`, `integrator`, `mcp_host`, `white_label`). Rows written here are marked
`registered` (like Cursor's hand-set row). Only the Hypha channel has a default MCP resource
(`AUTH_SERVER_RESOURCES`, for an `mcp_host` client); every other client names its resources with `--resource`.

**Environment (names only):** `OPS_DATABASE_URL` · `CONTROL_PLANE_APP_KEYS` (request-path tier key, also in Vercel) ·
`CONTROL_PLANE_OPS_KEYS` (ops-only tier key, never in Vercel) · `AUTH_SERVER_RESOURCES` · `OPS_ACTOR` (optional).
A keyring is `<keyId>:<base64 of 32 bytes>`, comma-separated; the first entry encrypts, all decrypt (add a new
first entry to rotate). A database that is not on this computer needs `--yes` for a write.

**Secrets:** a source's connection string is read from stdin or a named variable, never an argument; it is stored
as AES-256-GCM ciphertext in `control_plane_secrets` (the row id and key id are bound into the authenticated data)
and `channel_sources.secret_ref` only holds `enc:<id>`. Every ops read of a secret writes a `secret.read` audit row
before the value is returned. A new client secret is printed once to the terminal and never logged or audited.

**A source's database role** must own the app tables of that database, or bypass row-level security. The
`people` table has row-level security with policies for the app's signed-in role only, and every request looks the
person up in it by `sub` and adds their row at their first authorized request; under any other role the lookup finds no one and the insert is
refused, so every request on that channel fails.

**Sharing between channels** takes both sides, in any order. Repeating a command changes nothing and writes no audit
row; a side that ended can start again. Each command changes one
side only, except `channel revoke`: it is final, so it ends both sides of every pair with that channel. `all` is reserved: no channel can have it as its slug.

**Workflow rules** (which status may follow which, the slug fixed after `pending`, no way back to `pending`, the Hypha
channel refused for suspend/revoke/rename) live in the commands, with tests; the database holds only data rules.

### Turn it off

A database needs migration `0137` before the `client update-*` and `resource` commands run on it.

- **Now, without a deploy:** `resource disable <identifier>`, with the identifier exactly as configured
  (for example the `/api/v2` entry). No new token, no refresh, and requests are refused within a short
  time: the API answers 503, an MCP URL 404. Consents and tokens are kept, and `resource enable` restores
  it. A restart or deploy does not switch it back on; `channel activate` and `reactivate` do switch that
  channel's MCP URL on. `/mcp` and `/mcp/hypha` are switched separately and need `--allow-hypha-mcp`: while
  a Hypha MCP URL that new apps are linked to by default is off, new apps cannot register at all.
- **With a deploy:** remove the entry from `AUTH_SERVER_RESOURCES`. The API or the legacy `/mcp` then
  answers 404. Its row stays, so disable it too. Removing the only MCP entry turns every MCP URL off.
- **One app only:** `client suspend` (everything, reversible), `grant suspend` (one channel), or a
  narrower `grant update-ceiling` (some scopes).

### Control-plane keys

A channel's database connection string holds a password, so it is stored encrypted. The key that locks and unlocks
it is a **keyring** in an environment variable. There are two, with different values:

| Variable                 | Locks                                                               | Set in                                                                                                                                                 | Needed                                                                    |
| ------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `CONTROL_PLANE_APP_KEYS` | connection strings the running app reads (the default `--tier app`) | Vercel (Production; each other environment that reads sources gets its own key), and the admin's terminal while running `add-source` or `source check` | before the first `add-source`, and before the app reads encrypted sources |
| `CONTROL_PLANE_OPS_KEYS` | secrets only the script may read, never the app (`--tier ops`)      | the admin's terminal only, never Vercel                                                                                                                | only for `--tier ops` (not used yet)                                      |

One app key serves the whole platform (every channel and client), not one per channel. The app key in the admin's
terminal must be the same value as in Vercel: the script locks with it, the app unlocks with it.

**Create a key** (in your own terminal; the printed line is the whole value):

```powershell
node -e "console.log('app1:' + require('crypto').randomBytes(32).toString('base64'))"
```

The part before `:` is the key's name (letters, digits, `-`, `_`, up to 32), a version label: each encrypted secret
records which key locked it. Use `app1` / `ops1` first, then `app2`, `ops2`, ... for later keys.

**Keep it.** Store the whole line in the team vault, one entry per variable and environment (for example
`hypha-web · CONTROL_PLANE_APP_KEYS · production`). A lost or replaced key makes every secret it locked
unreadable; the affected sources then have to be entered again by hand. Never put a key in a file, a ticket or a chat.

**Change a key** by adding a new one in front and keeping the old one after it, comma-separated
(`app2:...,app1:...`): the first key locks new secrets, every key unlocks. Update Vercel and the vault entry together.
Remove an old key only when no stored secret uses it any more
(`select key_id, count(*) from control_plane_secrets group by key_id`).

### A read-only role for `reconcile`

`reconcile` runs in a read-only transaction, so the database refuses any write it might attempt. As a second guard,
run it with a role that can only read. The control-plane tables have row level security with no policies, so the
role needs `BYPASSRLS` to see their rows (where the database provider does not let the owner give it, a `FOR SELECT`
policy for the role on each control-plane table does the same). Create it once per database, as the database owner,
with a password from the vault (never in a file, a ticket or a chat):

```sql
CREATE ROLE hypha_reconcile LOGIN PASSWORD '<from the vault>' BYPASSRLS;
GRANT USAGE ON SCHEMA public TO hypha_reconcile;
GRANT SELECT ON channels, client_profiles, channel_client_grants, channel_shares, channel_inclusions,
  channel_sources, control_plane_audit,
  as_oauth_resource, as_oauth_client_resource, as_client_grant, as_client_grant_space TO hypha_reconcile;
GRANT SELECT ("clientId", "disabled", "scopes") ON as_oauth_client TO hypha_reconcile;
GRANT SELECT (id, tier, key_id) ON control_plane_secrets TO hypha_reconcile;
GRANT SELECT (id, slug) ON spaces TO hypha_reconcile;
GRANT SELECT (id, status, approved_at) ON app_operations TO hypha_reconcile;
GRANT SELECT (slug, channel_id, state, operation_id) ON space_slugs TO hypha_reconcile;
```

Only what `reconcile` reads: never a client secret, a signing key, a token or an encrypted connection string. When
`reconcile` starts reading another table or column, add it here and to the role.

A role made before migration 0135 needs this once, after that migration; without it `reconcile` stops with `failed: 42501`.
Where the role uses policies instead of `BYPASSRLS`, also add a `FOR SELECT` policy on both tables: without one,
`reconcile` sees no rows there and reports nothing.

```sql
GRANT SELECT ON channel_shares, channel_inclusions TO hypha_reconcile;
```

A role made before `reconcile` counted app operations needs this once, before the script is updated:

```sql
GRANT SELECT (slug) ON spaces TO hypha_reconcile;
GRANT SELECT (id, status, approved_at) ON app_operations TO hypha_reconcile;
GRANT SELECT (slug, channel_id, state, operation_id) ON space_slugs TO hypha_reconcile;
```

Where the role uses policies instead of `BYPASSRLS`, also add a `FOR SELECT` policy on `app_operations` and `space_slugs`:
without one, `reconcile` sees no rows there and reports nothing.

Then set `OPS_DATABASE_URL` to a connection string with that role for `reconcile` only; every other command needs the
owner role.
