/**
 * Entry point of the channel and client ops script (#2781 PR 3):
 *
 *   pnpm --filter @hypha-platform/auth-server ops <group> <command> [options]
 *   (or: tsx packages/auth-server/src/ops/cli.ts ...)
 *
 * The database is named only by `OPS_DATABASE_URL` (never a flag, so it stays out of the shell
 * history, and never a fallback to the app's own variables, so a mistake cannot reach another
 * database). Secrets in (a source's connection string) come from stdin or an environment variable;
 * secrets out (a new client secret) are printed once, to stdout, and nowhere else.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { userInfo } from 'node:os';
import { keyringsFromEnv } from '@hypha-platform/core/secrets/server';
import { defaultClientResources, parseList } from '../config';
import { createAuthDbPool, type AuthDbPool } from '../db';
import { LOCAL_HOSTS } from './constants';
import {
  CLIENT_AUTH_TYPES,
  CLIENT_PROFILE_KINDS,
  OpsError,
  activateChannel,
  addInclusion,
  PURGE_DAYS,
  RECHECK_DAYS,
  addSource,
  approveGrant,
  checkSource,
  ceilingCommand,
  classifyClient,
  createChannel,
  createClient,
  createGrant,
  createShare,
  endShare,
  listShares,
  listStuckOperations,
  purgeOperations,
  reactivateChannel,
  reactivateClient,
  reactivateGrant,
  recheckOperations,
  reconcile,
  removeInclusion,
  renameChannel,
  revokeChannel,
  setChannelOnchainVotes,
  setResourceDisabled,
  settleOperations,
  revokeClient,
  revokeGrant,
  rotateClient,
  suspendChannel,
  suspendClient,
  suspendGrant,
  updateClientOrigins,
  updateClientScopes,
  updateGrantCeiling,
  type ClientAuthType,
  type OpsContext,
  type ReconcileResult,
  type SettleOutcome,
  type StuckReason,
} from './index';

const USAGE = `Usage: ops <command> [options]

  channel create     --slug <slug> --name <name> [--owner-person-id <id>]
  channel rename     --slug <slug> --to <new-slug>            (only while pending)
  channel onchain-votes --slug <slug> --set <on|off>          (record its signal votes on chain; on by default)
  channel activate   --slug <slug>   (needs an active source; prints the connector URL)
  channel suspend    --slug <slug>
  channel reactivate --slug <slug>   (needs an active source; prints the connector URL)
  channel revoke     --slug <slug>                            (revokes its clients too)

  client create   --channel <slug> --kind <${CLIENT_PROFILE_KINDS.join('|')}>
                  --auth <${CLIENT_AUTH_TYPES.join('|')}> --name <name>
                  --redirect-uri <uri> [--redirect-uri ...] [--scope <s> ...]
                  [--resource <identifier> ...] [--jwks-file <path>] [--client-id <id>]
                  [--owner-person-id <id>] [--contact-email <e>] [--description <d>]
                  [--allowed-origin <origin> ...]
  client rotate   --client-id <id> [--jwks-file <path>]
  client suspend|reactivate|revoke --client-id <id>
  client classify --client-id <id> [--kind <k>] [--name <n>]
                  [--owner-person-id <id> | --clear-owner] [--contact-email <e>] [--description <d>]
  client update-scopes  --client-id <id> [--add-scope <s> ...] [--remove-scope <s> ...]
                  [--allow-spaces-create]   (apps registered through ops; ceilings are not changed)
  client update-origins --client-id <id> [--add-origin <o> ...] [--remove-origin <o> ...]

  resource disable <identifier> [--allow-hypha-mcp]   (no new tokens, no refresh, requests refused)
  resource enable  <identifier>

  grant create   --channel <slug> --client-id <id> [--scope <s> ...] [--note <n>] [--pending]
                 [--approved-by-person-id <id>] [--requested-by-person-id <id>]
                 (ceiling default: the client's scopes; name it for a client not seen yet)
  grant approve  --channel <slug> --client-id <id> [--approved-by-person-id <id>]
  grant update-ceiling --channel <slug> --client-id <id> --scope <s> [--scope ...]
  grant suspend|reactivate|revoke --channel <slug> --client-id <id>

  share create|end   --channel <slug> --with <slug>   (--channel opens its spaces to --with, read only)
  include add|remove --channel <slug> --from <slug>   (--channel's apps show the spaces --from shares)
  share list         (read-only: both sides of every pair, and whether it is effective)

  add-source   --channel <slug> --level <L0|L1|L2> (--secret-stdin | --secret-env <NAME>)
               [--environment production] [--purpose main] [--provider neon] [--region <r>]
               [--schema-version <v>] [--tier app|ops]
  source check --channel <slug> [--environment production] [--purpose main]

  operation list    --channel <slug>   (read-only: app operations that did not finish by themselves)
  operation settle  --channel <slug> [--operation <id> [--end-unsaved]]
                    (ends what is not on chain, frees slugs of failed ones; --end-unsaved gives up on
                    a Space that is on chain and could not be saved)
  operation recheck --channel <slug> [--days <n>]   (read-only: saved Spaces against final blocks; ${RECHECK_DAYS} days)
  operation purge   --channel <slug> [--older-than-days <n>]   (deletes ended ones without a Space; ${PURGE_DAYS} days)

  reconcile          (read-only: reports drift, with a hint for each finding)

Exit codes: 0 done, 1 refused, 2 drift or operations left to look at, 3 source check failed, 64 usage, 77 forbidden (Hypha channel)
Common options: --json, --yes (needed for a database that is not on this computer), --actor <name>
Environment: OPS_DATABASE_URL (required), CONTROL_PLANE_APP_KEYS, CONTROL_PLANE_OPS_KEYS,
             AUTH_SERVER_RESOURCES, MCP_WRITES_ENABLED, OPS_ACTOR,
             OPS_RPC_URL (a Base endpoint for operation settle and recheck; the public one without it)
`;

const OPTIONS = {
  slug: { type: 'string' },
  set: { type: 'string' },
  name: { type: 'string' },
  to: { type: 'string' },
  environment: { type: 'string' },
  purpose: { type: 'string' },
  channel: { type: 'string' },
  with: { type: 'string' },
  from: { type: 'string' },
  kind: { type: 'string' },
  auth: { type: 'string' },
  'redirect-uri': { type: 'string', multiple: true },
  scope: { type: 'string', multiple: true },
  resource: { type: 'string', multiple: true },
  'allowed-origin': { type: 'string', multiple: true },
  'add-scope': { type: 'string', multiple: true },
  'remove-scope': { type: 'string', multiple: true },
  'allow-spaces-create': { type: 'boolean' },
  'add-origin': { type: 'string', multiple: true },
  'remove-origin': { type: 'string', multiple: true },
  'allow-hypha-mcp': { type: 'boolean' },
  'jwks-file': { type: 'string' },
  'client-id': { type: 'string' },
  'owner-person-id': { type: 'string' },
  'clear-owner': { type: 'boolean' },
  note: { type: 'string' },
  pending: { type: 'boolean' },
  'approved-by-person-id': { type: 'string' },
  'requested-by-person-id': { type: 'string' },
  'contact-email': { type: 'string' },
  description: { type: 'string' },
  operation: { type: 'string' },
  'end-unsaved': { type: 'boolean' },
  days: { type: 'string' },
  'older-than-days': { type: 'string' },
  level: { type: 'string' },
  provider: { type: 'string' },
  region: { type: 'string' },
  'schema-version': { type: 'string' },
  tier: { type: 'string' },
  'secret-stdin': { type: 'boolean' },
  'secret-env': { type: 'string' },
  json: { type: 'boolean' },
  yes: { type: 'boolean' },
  actor: { type: 'string' },
  help: { type: 'boolean' },
} as const;

export type CliIo = {
  out(line: string): void;
  err(line: string): void;
  readStdin(): Promise<string>;
};

const defaultIo: CliIo = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
  readStdin: async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  },
};

function need<T>(value: T | undefined, flag: string): T {
  if (value === undefined || value === '')
    throw new OpsError('invalid', `--${flag} is required`);
  return value;
}

function positiveInteger(
  value: string | undefined,
  flag: string,
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1)
    throw new OpsError('invalid', `--${flag} must be a positive integer`);
  return n;
}

const personId = (value: string | undefined, flag = 'owner-person-id') =>
  positiveInteger(value, flag);

function readJwks(path: string | undefined): unknown {
  if (path === undefined) return undefined;
  // `--jwks-file=` is a mistake, not "no key set": for a secret client it would rotate the secret.
  if (path === '')
    throw new OpsError('invalid', '--jwks-file must name a file');
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new OpsError('invalid', `cannot read a JSON key set from ${path}`);
  }
}

const describeOperation = (o: {
  operationId: string;
  slug: string;
  reason: StuckReason;
  since: string;
  web3SpaceId: number | null;
}) =>
  `${o.operationId} "${o.slug}" ${o.reason} since ${o.since}${
    o.web3SpaceId === null ? '' : ` (on-chain id ${o.web3SpaceId})`
  }`;

const STUCK_NOTES: Record<StuckReason, string> = {
  not_checked:
    'sent, its 24 hours are over and nobody checked it: operation settle',
  not_saved:
    'its Space is on chain and could not be saved: the app or the approval page saves it on its next check; to give up: operation settle --operation <id> --end-unsaved',
  slug_kept: 'it failed and still has its slug: operation settle',
  unknown_operation:
    'the slug is claimed for an operation this channel does not have: find out why; to free it: operation settle --operation <id>',
};

const SETTLE_NOTES: Record<SettleOutcome, string> = {
  ended: 'ended; its slug is free, unless a Space has it',
  slug_freed: 'its slug is free',
  on_chain:
    'left: it is on chain, and the app or the approval page saves it on its next check; to give up on it, name it with --operation and add --end-unsaved',
  not_final:
    'left: its last blocks are not final on chain yet; run it again later',
  unfinished:
    'left: the chain was not searched to its end; run it again, it goes on from there',
  unavailable:
    'left: the chain could not be read; run it again, it goes on from there (OPS_RPC_URL names another endpoint)',
  left: 'left: find out why, then name it with --operation to free the slug',
  changed: 'settled by something else meanwhile',
};

/** Runs one command; returns the exit code. `pool` is injectable for tests. */
export async function runCli(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
  io: CliIo = defaultIo,
  injected?: { pool?: AuthDbPool; beforeCommit?: OpsContext['beforeCommit'] },
): Promise<number> {
  let parsed: ReturnType<
    typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>
  >;
  try {
    parsed = parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    io.err(`${(error as Error).message}\n\n${USAGE}`);
    return 64;
  }
  const { values: v, positionals } = parsed;
  if (v.help || positionals.length === 0) {
    io.out(USAGE);
    return v.help ? 0 : 64;
  }
  const command =
    positionals[0] === 'add-source' || positionals[0] === 'reconcile'
      ? positionals[0]
      : `${positionals[0]} ${positionals[1] ?? ''}`.trim();

  // The exact shape: `<group> <verb>`, `add-source` / `reconcile` alone, or `resource <verb>
  // <identifier>`. An extra word is refused before anything runs (`channel revoke --slug x
  // dry-run` must not revoke).
  const words =
    positionals[0] === 'add-source' || positionals[0] === 'reconcile'
      ? 1
      : positionals[0] === 'resource'
      ? 3
      : 2;
  if (positionals.length !== words) {
    // Only the count: an extra word can be a pasted connection string, and is never echoed.
    io.err(`unexpected arguments: ${
      positionals.length > words
        ? `${positionals.length - words} extra word(s) after the command`
        : 'the command is incomplete'
    }

${USAGE}`);
    return 64;
  }
  const databaseUrl =
    env.OPS_DATABASE_URL ??
    (injected?.pool ? 'postgres://localhost/injected' : undefined);
  if (!databaseUrl) {
    io.err('OPS_DATABASE_URL is not set: name the database to act on.');
    return 64;
  }
  let target: URL;
  try {
    target = new URL(databaseUrl);
  } catch {
    io.err('OPS_DATABASE_URL is not a valid URL.');
    return 64;
  }
  // `source check` decrypts a secret and writes audit rows, so it needs --yes on a remote target.
  // So does reading the operations of a channel with its own database; Hypha's are in this one.
  const readOnly =
    command === 'reconcile' ||
    command === 'share list' ||
    ((command === 'operation list' || command === 'operation recheck') &&
      v.channel === 'hypha');
  // The driver lets a `host` query parameter override the URL's host, so the guard cannot trust it.
  if (target.searchParams.has('host') || target.searchParams.has('hostaddr')) {
    io.err('OPS_DATABASE_URL must not use a host or hostaddr query parameter.');
    return 64;
  }
  const local = LOCAL_HOSTS.has(target.hostname);
  if (!local && !readOnly && !v.yes) {
    io.err(
      `Target ${target.hostname}${target.pathname} is not on this computer: add --yes to write to it.`,
    );
    return 64;
  }
  const actor =
    v.actor ??
    env.OPS_ACTOR ??
    `ops-script:${userInfo().username || 'unknown'}`;
  // The banner names the host and database only: never the user or password.
  io.err(`target: ${target.hostname}${target.pathname}   actor: ${actor}`);

  let keyrings: ReturnType<typeof keyringsFromEnv>;
  try {
    keyrings = keyringsFromEnv(env);
  } catch {
    io.err(
      'CONTROL_PLANE_APP_KEYS or CONTROL_PLANE_OPS_KEYS is malformed: each entry is <keyId>:<base64 of 32 bytes>, key ids unique.',
    );
    return 64;
  }
  let exitCode = 0;
  const pool = injected?.pool ?? createAuthDbPool(databaseUrl);
  const ctx: OpsContext = {
    pool,
    actor,
    keyrings,
    remoteAllowed: v.yes === true,
    env,
    mcpResources: defaultClientResources(parseList(env.AUTH_SERVER_RESOURCES)),
    mcpWritesEnabled: env.MCP_WRITES_ENABLED === 'true',
    beforeCommit: injected?.beforeCommit,
  };
  const emit = (result: unknown, text: string) =>
    io.out(v.json ? JSON.stringify(result) : text);
  // The command succeeded, but the client is not linked yet (`linkAfterCommit`); in --json as
  // linkRetryFailed.
  const linkRetryWarning = (r: object) =>
    'linkRetryFailed' in r && r.linkRetryFailed
      ? '\nwarning: linking the client to the channel failed after commit; it is linked again when the client next connects'
      : '';

  try {
    switch (command) {
      case 'channel create': {
        const r = await createChannel(ctx, {
          slug: need(v.slug, 'slug'),
          displayName: need(v.name, 'name'),
          ownerPersonId: personId(v['owner-person-id']),
        });
        emit(r, `channel "${r.slug}" created (pending). id ${r.id}`);
        break;
      }
      case 'channel rename': {
        const r = await renameChannel(ctx, {
          slug: need(v.slug, 'slug'),
          newSlug: need(v.to, 'to'),
        });
        emit(r, `channel renamed to "${r.slug}"`);
        break;
      }
      case 'channel onchain-votes': {
        const setting = need(v.set, 'set');
        if (setting !== 'on' && setting !== 'off')
          throw new OpsError('invalid', '--set must be "on" or "off"');
        const r = await setChannelOnchainVotes(ctx, {
          slug: need(v.slug, 'slug'),
          enabled: setting === 'on',
        });
        emit(
          r,
          `channel "${r.slug}": signal votes on chain are ${
            r.publishVotesOnChain ? 'on' : 'off'
          }`,
        );
        break;
      }
      case 'channel activate':
      case 'channel reactivate': {
        const run =
          command === 'channel activate' ? activateChannel : reactivateChannel;
        const r = await run(ctx, {
          slug: need(v.slug, 'slug'),
        });
        emit(
          r,
          `channel "${r.slug}" is ${r.status}. Connector URL: ${r.connectorUrl}`,
        );
        break;
      }
      case 'channel suspend': {
        const r = await suspendChannel(ctx, { slug: need(v.slug, 'slug') });
        emit(r, `channel "${r.slug}" is ${r.status}`);
        break;
      }
      case 'channel revoke': {
        const r = await revokeChannel(ctx, { slug: need(v.slug, 'slug') });
        emit(
          r,
          `channel "${r.slug}" is revoked: ${r.clients.length} client(s) revoked, ${r.sources} source(s) suspended (data kept), ${r.pairsEnded} share(s) and inclusion(s) ended`,
        );
        break;
      }
      case 'client create': {
        const r = await createClient(ctx, {
          channelSlug: need(v.channel, 'channel'),
          kind: need(v.kind, 'kind') as never,
          auth: need(v.auth, 'auth') as ClientAuthType,
          displayName: need(v.name, 'name'),
          redirectUris: v['redirect-uri'] ?? [],
          scopes: v.scope,
          resources: v.resource,
          jwks: readJwks(v['jwks-file']),
          clientId: v['client-id'],
          ownerPersonId: personId(v['owner-person-id']),
          contactEmail: v['contact-email'],
          description: v.description,
          allowedOrigins: v['allowed-origin'],
        });
        if (v.json) io.out(JSON.stringify(r));
        else {
          io.out(
            `client created on channel "${r.channel}" (${r.kind}, ${r.auth})`,
          );
          io.out(`client_id:     ${r.clientId}`);
          if (r.clientSecret) {
            io.out(`client_secret: ${r.clientSecret}`);
            io.out(
              'The secret is shown once and is not stored in clear text: copy it now.',
            );
          }
        }
        break;
      }
      case 'client rotate': {
        const r = await rotateClient(ctx, {
          clientId: need(v['client-id'], 'client-id'),
          jwks: readJwks(v['jwks-file']),
        });
        if (v.json) io.out(JSON.stringify(r));
        else {
          io.out(`client "${r.clientId}" rotated (${r.auth})`);
          if (r.clientSecret) {
            io.out(`client_secret: ${r.clientSecret}`);
            io.out(
              'The secret is shown once and is not stored in clear text: copy it now.',
            );
          }
        }
        break;
      }
      case 'client suspend':
      case 'client reactivate':
      case 'client revoke': {
        const run =
          command === 'client suspend'
            ? suspendClient
            : command === 'client reactivate'
            ? reactivateClient
            : revokeClient;
        const r = await run(ctx, {
          clientId: need(v['client-id'], 'client-id'),
        });
        emit(r, `client "${r.clientId}" is ${r.status}`);
        break;
      }
      case 'client classify': {
        if (v['clear-owner'] && v['owner-person-id'] !== undefined)
          throw new OpsError(
            'invalid',
            'use either --owner-person-id or --clear-owner, not both',
          );
        const r = await classifyClient(ctx, {
          clientId: need(v['client-id'], 'client-id'),
          kind: v.kind as never,
          displayName: v.name,
          ownerPersonId: v['clear-owner']
            ? null
            : personId(v['owner-person-id']),
          contactEmail: v['contact-email'],
          description: v.description,
        });
        emit(r, `client "${r.clientId}": ${r.kind}, "${r.displayName}"`);
        break;
      }
      case 'client update-scopes': {
        const clientId = need(v['client-id'], 'client-id');
        const r = await updateClientScopes(ctx, {
          clientId,
          add: v['add-scope'],
          remove: v['remove-scope'],
          allowSpacesCreate: v['allow-spaces-create'],
        });
        const lines = [
          `client "${r.clientId}" scopes: ${r.scopes.join(' ')}${
            r.changed ? '' : ' (no change)'
          }`,
        ];
        if (r.added.length)
          lines.push(
            `added ${r.added.join(
              ' ',
            )}: tokens already issued do not gain it; a person approves it when the app next asks`,
          );
        if (r.removed.length)
          lines.push(
            `removed ${r.removed.join(
              ' ',
            )}: a connection holding it fails at its next refresh and must be approved again`,
          );
        if (r.ceilings.length)
          lines.push(
            'these grants do not allow it yet; to allow it, run:',
            ...r.ceilings.map((c) =>
              ceilingCommand(c.channel, r.clientId, c.scopes),
            ),
          );
        if (r.unusable.length)
          lines.push(
            `warning: no resource linked to this client accepts ${r.unusable.join(
              ' ',
            )} now`,
          );
        emit(r, lines.join('\n'));
        break;
      }
      case 'client update-origins': {
        const r = await updateClientOrigins(ctx, {
          clientId: need(v['client-id'], 'client-id'),
          add: v['add-origin'],
          remove: v['remove-origin'],
        });
        const missing = r.notFound.length
          ? `\nwarning: not in the list, so not removed: ${r.notFound.join(
              ' ',
            )}`
          : '';
        emit(
          r,
          `client "${r.clientId}" allowed origins: ${
            r.origins.join(' ') || '(none)'
          }${r.changed ? '' : ' (no change)'}${missing}`,
        );
        break;
      }
      case 'resource disable':
      case 'resource enable': {
        const disabled = command === 'resource disable';
        const r = await setResourceDisabled(ctx, {
          identifier: positionals[2]!,
          disabled,
          allowHyphaMcp: v['allow-hypha-mcp'],
        });
        emit(
          r,
          `resource ${r.identifier} is ${disabled ? 'disabled' : 'enabled'}${
            r.changed ? '' : ' (no change)'
          }${
            disabled
              ? '\nno new tokens and no refresh; requests to it are refused within a short time (503 on the API, 404 on an MCP URL).\nconsents and tokens are kept: "resource enable" restores it.'
              : ''
          }`,
        );
        break;
      }
      case 'grant create': {
        const r = await createGrant(ctx, {
          channelSlug: need(v.channel, 'channel'),
          clientId: need(v['client-id'], 'client-id'),
          scopes: v.scope,
          note: v.note,
          pending: !!v.pending,
          approvedByPersonId: personId(
            v['approved-by-person-id'],
            'approved-by-person-id',
          ),
          requestedByPersonId: personId(
            v['requested-by-person-id'],
            'requested-by-person-id',
          ),
        });
        emit(
          r,
          `grant of "${r.clientId}" on channel "${r.channel}": ${
            r.status
          }, ceiling ${r.ceiling.join(' ')}${linkRetryWarning(r)}`,
        );
        break;
      }
      case 'grant approve':
      case 'grant update-ceiling':
      case 'grant suspend':
      case 'grant reactivate':
      case 'grant revoke': {
        const target = {
          channelSlug: need(v.channel, 'channel'),
          clientId: need(v['client-id'], 'client-id'),
        };
        const r =
          command === 'grant approve'
            ? await approveGrant(ctx, {
                ...target,
                approvedByPersonId: personId(
                  v['approved-by-person-id'],
                  'approved-by-person-id',
                ),
              })
            : command === 'grant update-ceiling'
            ? await updateGrantCeiling(ctx, {
                ...target,
                scopes: need(v.scope?.length ? v.scope : undefined, 'scope'),
              })
            : command === 'grant suspend'
            ? await suspendGrant(ctx, target)
            : command === 'grant reactivate'
            ? await reactivateGrant(ctx, target)
            : await revokeGrant(ctx, target);
        emit(
          r,
          `grant of "${r.clientId}" on channel "${r.channel}": ${
            r.status
          }, ceiling ${r.ceiling.join(' ')}${linkRetryWarning(r)}`,
        );
        break;
      }
      case 'share create':
      case 'share end': {
        const run = command === 'share create' ? createShare : endShare;
        const r = await run(ctx, {
          channelSlug: need(v.channel, 'channel'),
          withSlug: need(v.with, 'with'),
        });
        emit(
          r,
          `share of "${r.channel}" with "${r.other}": ${r.status}${
            r.changed ? '' : ' (no change)'
          }`,
        );
        break;
      }
      case 'include add':
      case 'include remove': {
        const run = command === 'include add' ? addInclusion : removeInclusion;
        const r = await run(ctx, {
          channelSlug: need(v.channel, 'channel'),
          fromSlug: need(v.from, 'from'),
        });
        emit(
          r,
          `inclusion of "${r.other}" in "${r.channel}": ${r.status}${
            r.changed ? '' : ' (no change)'
          }`,
        );
        break;
      }
      case 'share list': {
        const r = await listShares(ctx);
        const lines = r.pairs.map((p) => {
          const ceiling = p.ceiling ? ` (${p.ceiling.join(' ')})` : '';
          const effect = p.effective
            ? 'effective'
            : `not effective (${p.blockedBy.join(', ')})`;
          return `${p.from} -> ${p.to}: share ${p.share}${ceiling}, inclusion ${p.inclusion}, ${effect}`;
        });
        emit(r, lines.join('\n') || 'no shares or inclusions');
        return 0;
      }
      case 'add-source': {
        if (!!v['secret-stdin'] === !!v['secret-env'])
          throw new OpsError(
            'invalid',
            'give the connection string with exactly one of --secret-stdin or --secret-env',
          );
        const secret = v['secret-stdin']
          ? (await io.readStdin()).trim()
          : env[v['secret-env']!] ?? '';
        if (!secret)
          throw new OpsError('invalid', 'the connection string is empty');
        const r = await addSource(ctx, {
          channelSlug: need(v.channel, 'channel'),
          secret,
          level: need(v.level, 'level') as never,
          environment: v.environment,
          purpose: v.purpose,
          provider: v.provider as never,
          region: v.region,
          schemaVersion: v['schema-version'],
          tier: v.tier as never,
        });
        emit(
          r,
          `source added (${r.status}). id ${r.sourceId}, ref ${r.secretRef}`,
        );
        break;
      }
      case 'source check': {
        const r = await checkSource(ctx, {
          channelSlug: need(v.channel, 'channel'),
          environment: v.environment,
          purpose: v.purpose,
        });
        emit(
          r,
          r.ok
            ? `source ${r.sourceId}: connection ok`
            : `source ${r.sourceId}: failed at ${r.stage} (${
                r.code ?? 'unknown'
              })`,
        );
        exitCode = r.ok ? 0 : 3;
        break;
      }
      case 'operation list': {
        const r = await listStuckOperations(ctx, {
          channelSlug: need(v.channel, 'channel'),
        });
        const lines = r.operations.map(
          (o) => `${describeOperation(o)}\n      ${STUCK_NOTES[o.reason]}`,
        );
        emit(
          r,
          lines.join('\n') || `channel "${r.channel}": nothing needs attention`,
        );
        return r.operations.length ? 2 : 0;
      }
      case 'operation settle': {
        const r = await settleOperations(ctx, {
          channelSlug: need(v.channel, 'channel'),
          // Given and empty is a mistake, not "all of them".
          operationId:
            v.operation === undefined
              ? undefined
              : need(v.operation, 'operation'),
          endUnsaved: v['end-unsaved'],
        });
        const lines = r.operations.map(
          (o) => `${describeOperation(o)}\n      ${SETTLE_NOTES[o.outcome]}`,
        );
        emit(
          r,
          lines.join('\n') || `channel "${r.channel}": nothing to settle`,
        );
        exitCode = r.operations.every((o) =>
          ['ended', 'slug_freed', 'changed'].includes(o.outcome),
        )
          ? 0
          : 2;
        break;
      }
      case 'operation recheck': {
        const r = await recheckOperations(ctx, {
          channelSlug: need(v.channel, 'channel'),
          days: positiveInteger(v.days, 'days'),
        });
        emit(
          r,
          [
            `channel "${r.channel}": ${r.checked} saved in the last ${r.days} day(s), ${r.operations.length} not as expected, ${r.notFinal} too recent to tell`,
            ...r.operations.map(
              (o) =>
                `${o.operationId} "${o.slug}" (on-chain id ${o.web3SpaceId}): ${o.outcome}`,
            ),
          ].join('\n'),
        );
        return r.operations.length ? 2 : 0;
      }
      case 'operation purge': {
        const r = await purgeOperations(ctx, {
          channelSlug: need(v.channel, 'channel'),
          olderThanDays: positiveInteger(
            v['older-than-days'],
            'older-than-days',
          ),
        });
        emit(
          r,
          `channel "${r.channel}": ${r.operations} operation(s) and ${r.reservations} reservation(s) older than ${r.olderThanDays} days deleted`,
        );
        break;
      }
      case 'reconcile': {
        const r = await reconcile(ctx);
        printReport(io, r, !!v.json);
        return r.drift > 0 ? 2 : 0;
      }
      default:
        io.err(`unknown command "${command}"\n\n${USAGE}`);
        return 64;
    }
    // Every command ends with a read-only reconcile, so drift is seen the moment it appears.
    // The command has already committed; its exit code does not depend on this, even if the scan fails.
    try {
      const report = await reconcile(ctx);
      if (report.drift > 0 || report.findings.length > 0)
        printReport(io, report, !!v.json, true);
    } catch {
      io.err(
        'warning: the follow-up reconcile could not run; the command itself succeeded.',
      );
    }
    return exitCode;
  } catch (error) {
    if (error instanceof OpsError) {
      io.err(`refused (${error.code}): ${error.message}`);
      return error.code === 'forbidden' ? 77 : 1;
    }
    // Unexpected: a short code only, never the driver's message (it can name hosts or values).
    io.err(
      `failed: ${(error as { code?: string }).code ?? 'unexpected error'}`,
    );
    return 1;
  } finally {
    // A pool the caller injected (a test) is the caller's to close.
    if (!injected?.pool) await pool.end().catch(() => undefined);
  }
}

function printReport(
  io: CliIo,
  r: ReconcileResult,
  json: boolean,
  trailer = false,
) {
  // A trailer never shares stdout with a command's JSON result: that stays one parseable document.
  if (json)
    return trailer
      ? io.err(JSON.stringify({ reconcile: r }))
      : io.out(JSON.stringify(r));
  io.out(
    `${trailer ? 'reconcile: ' : ''}${r.drift} drift, ${
      r.findings.length - r.drift
    } info`,
  );
  for (const f of r.findings)
    io.out(
      `  [${f.severity}] ${f.code} ${f.subject}: ${f.note}
      what to do: ${f.hint}`,
    );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  // exitCode, not process.exit: lets a large report on a pipe flush before the process ends.
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
