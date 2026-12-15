import { randomUUID } from 'node:crypto';
import pg from 'pg';
import {
  SecretStoreError,
  createSecretStore,
  encryptSecret,
  type EncryptedSecret,
  type SecretStore,
  type SecretTier,
} from '@hypha-platform/core/secrets/server';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  ADD_SOURCE_STATUSES,
  DEFAULT_SOURCE_ENVIRONMENT,
  MAIN_SOURCE_PURPOSE,
  SOURCE_ENVIRONMENT_PATTERN,
  SOURCE_PURPOSE_PATTERN,
  SOURCE_LEVELS,
  SOURCE_PROVIDERS,
  type AddSourceStatus,
  type SourceLevel,
  type SourceProvider,
} from './constants';
import {
  OpsError,
  inTransaction,
  isUniqueViolation,
  type OpsContext,
} from './context';
import { writeAudit } from './audit';
import { lockChannel } from './channels';

/**
 * Source commands (#2781). A source is the Postgres database a channel's data lives in. Its
 * connection string is a secret: it is stored encrypted in `control_plane_secrets` (the ops
 * environment holds the key), and the registry row `channel_sources` only names it as
 * `secret_ref = 'enc:<id>'`.
 */
export type AddSourceInput = {
  channelSlug: string;
  /** The connection string. Read from stdin or an environment variable by the entry point. */
  secret: string;
  environment?: string;
  /** What the source is for: `main` (default, the one requests read) or another name (`matrix`). */
  purpose?: string;
  level: SourceLevel;
  provider?: SourceProvider;
  region?: string;
  schemaVersion?: string;
  /** `active` (default) when the database is ready; `provisioning` while it is being made. */
  status?: AddSourceStatus;
  /** Which key encrypts it: `app` (default, the request path can read it) or `ops`. */
  tier?: SecretTier;
};

const POSTGRES_URL = /^postgres(?:ql)?:\/\//;

const CHECK_TIMEOUT_MS = 8000;
const TIMEOUT_PARAMS = [
  'connect_timeout',
  'query_timeout',
  'statement_timeout',
  'lock_timeout',
  'idle_in_transaction_session_timeout',
  'keepalives_idle',
];

/** The driver lets URL parameters override the client options: drop the ones that set a timeout. */
export function withoutTimeoutParams(value: string): string {
  const url = new URL(value);
  for (const name of TIMEOUT_PARAMS) url.searchParams.delete(name);
  return url.toString();
}

function validateConnectionString(value: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new OpsError('invalid', 'the secret is not a connection URL');
  }
  if (!POSTGRES_URL.test(value) || !parsed.hostname || value.length > 4000)
    throw new OpsError(
      'invalid',
      'the secret must be a postgres:// or postgresql:// connection URL',
    );
}

export async function addSource(
  ctx: OpsContext,
  input: AddSourceInput,
): Promise<{ sourceId: string; secretRef: string; status: AddSourceStatus }> {
  const environment = input.environment ?? DEFAULT_SOURCE_ENVIRONMENT;
  const purpose = input.purpose ?? MAIN_SOURCE_PURPOSE;
  const provider = input.provider ?? 'neon';
  const status = input.status ?? 'active';
  const tier = input.tier ?? 'app';
  if (!SOURCE_ENVIRONMENT_PATTERN.test(environment))
    throw new OpsError(
      'invalid',
      'environment must be lowercase letters, digits and "-"',
    );
  if (!SOURCE_PURPOSE_PATTERN.test(purpose))
    throw new OpsError(
      'invalid',
      'purpose must be lowercase letters, digits and "-"',
    );
  if (!(SOURCE_LEVELS as readonly string[]).includes(input.level))
    throw new OpsError(
      'invalid',
      `level must be one of ${SOURCE_LEVELS.join(', ')}`,
    );
  if (!(SOURCE_PROVIDERS as readonly string[]).includes(provider))
    throw new OpsError(
      'invalid',
      `provider must be one of ${SOURCE_PROVIDERS.join(', ')}`,
    );
  if (!(ADD_SOURCE_STATUSES as readonly string[]).includes(status))
    throw new OpsError(
      'invalid',
      `status must be one of ${ADD_SOURCE_STATUSES.join(', ')}`,
    );
  if (tier !== 'app' && tier !== 'ops')
    throw new OpsError('invalid', 'tier must be app or ops');
  validateConnectionString(input.secret);

  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.channelSlug);
    if (channel.status === 'revoked')
      throw new OpsError('state', `channel "${channel.slug}" is revoked`);
    // L0 is the platform-shared database: only Hypha's own channel lives there.
    if (input.level === 'L0' && channel.id !== HYPHA_CHANNEL_ID)
      throw new OpsError(
        'invalid',
        'level L0 is the platform database: Hypha only',
      );
    let encrypted: EncryptedSecret;
    try {
      encrypted = encryptSecret(input.secret, tier, ctx.keyrings);
    } catch (error) {
      if (error instanceof SecretStoreError)
        throw new OpsError(
          'invalid',
          `no ${tier}-tier encryption key is set (${error.code})`,
        );
      throw error;
    }
    const sourceId = randomUUID();
    try {
      // The secret row first (the registry row names it), both in this transaction.
      await tx.query(
        `insert into control_plane_secrets (id, tier, key_id, payload) values ($1, $2, $3, $4)`,
        [encrypted.id, encrypted.tier, encrypted.keyId, encrypted.payload],
      );
      await tx.query(
        `insert into channel_sources
           (id, channel_id, source_type, environment, level, provider, region, status, schema_version, secret_ref, purpose)
         values ($1, $2, 'postgres', $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          sourceId,
          channel.id,
          environment,
          input.level,
          provider,
          input.region ?? null,
          status,
          input.schemaVersion ?? null,
          `enc:${encrypted.id}`,
          purpose,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error))
        throw new OpsError(
          'conflict',
          `channel "${channel.slug}" already has a ${purpose} ${environment} source`,
        );
      throw error;
    }
    await writeAudit(tx, ctx.actor, {
      action: 'source.add',
      channelId: channel.id,
      sourceId,
      detail: {
        channel: channel.slug,
        environment,
        purpose,
        level: input.level,
        provider,
        region: input.region ?? null,
        status,
        tier,
        keyId: encrypted.keyId,
      },
    });
    return { sourceId, secretRef: `enc:${encrypted.id}`, status };
  });
}

/**
 * The secret store the ops script reads with: `enc:` rows from `control_plane_secrets`, `env:`
 * from the context's environment, and every read written to the audit trail (S8) before the value
 * is returned. The audit row is its own statement, committed even if the command later fails: a
 * read that happened is always on record.
 */
export function createOpsSecretStore(
  ctx: OpsContext,
  scope: { channelId?: string; sourceId?: string } = {},
): SecretStore {
  return createSecretStore({
    env: ctx.env,
    keyrings: ctx.keyrings,
    rows: {
      async load(id) {
        const { rows } = await ctx.pool.query<{
          id: string;
          tier: SecretTier;
          key_id: string;
          payload: string;
        }>(
          `select id, tier, key_id, payload from control_plane_secrets where id = $1`,
          [id],
        );
        const row = rows[0];
        return row
          ? {
              id: row.id,
              tier: row.tier,
              keyId: row.key_id,
              payload: row.payload,
            }
          : null;
      },
    },
    onRead: (event) =>
      writeAudit(ctx.pool, ctx.actor, {
        action: 'secret.read',
        channelId: scope.channelId,
        sourceId: scope.sourceId,
        detail: {
          reason: event.reason,
          scheme: event.scheme,
          target: event.target,
          tier: event.tier,
        },
      }),
  });
}

/**
 * Reads a source's secret (audited), connects with it and runs `select 1`. Reports ok or the
 * failing stage, never the connection string. Meant to run before `channel activate` and by the
 * provisioning flow (#2783) to prove the stored secret works.
 */
export async function checkSource(
  ctx: OpsContext,
  input: { channelSlug: string; environment?: string; purpose?: string },
): Promise<{
  sourceId: string;
  environment: string;
  ok: boolean;
  stage: 'secret' | 'connect' | 'ok';
  code?: string;
}> {
  const environment = input.environment ?? DEFAULT_SOURCE_ENVIRONMENT;
  const purpose = input.purpose ?? MAIN_SOURCE_PURPOSE;
  const { rows } = await ctx.pool.query<{
    id: string;
    channel_id: string;
    secret_ref: string;
    status: string;
  }>(
    `select s.id, s.channel_id, s.secret_ref, s.status
       from channel_sources s join channels c on c.id = s.channel_id
      where c.slug = $1 and s.source_type = 'postgres' and s.environment = $2
        and s.purpose = $3`,
    [input.channelSlug, environment, purpose],
  );
  const source = rows[0];
  if (!source)
    throw new OpsError(
      'not_found',
      `channel "${input.channelSlug}" has no ${purpose} ${environment} source`,
    );
  const base = { sourceId: source.id, environment };
  const store = createOpsSecretStore(ctx, {
    channelId: source.channel_id,
    sourceId: source.id,
  });
  let result: Awaited<ReturnType<typeof checkSource>>;
  let value: string;
  try {
    value = await store.resolve(source.secret_ref, 'source.check');
  } catch (error) {
    const code =
      error instanceof SecretStoreError ? error.code : 'secret_failed';
    result = { ...base, ok: false, stage: 'secret', code };
    await recordCheck(ctx, source, result);
    return result;
  }
  let client: pg.Client | undefined;
  try {
    // Built inside the try: the driver decodes the URL here and throws on a malformed escape.
    client = new pg.Client({
      connectionString: withoutTimeoutParams(value),
      connectionTimeoutMillis: CHECK_TIMEOUT_MS,
      query_timeout: CHECK_TIMEOUT_MS,
    });
    // A dropped socket also emits `error`; without a listener the process would exit before the
    // failure below is recorded. The query's own rejection carries the result.
    client.on('error', () => undefined);
    await client.connect();
    await client.query('select 1');
    result = { ...base, ok: true, stage: 'ok' };
  } catch (error) {
    // The driver's message can echo host details: keep only its short code.
    const code = (error as { code?: string }).code ?? 'connect_failed';
    result = { ...base, ok: false, stage: 'connect', code };
  } finally {
    await closeWithin(client, CHECK_TIMEOUT_MS);
  }
  await recordCheck(ctx, source, result);
  return result;
}

/** Ends the connection, but waits no longer than the budget: after it the socket is destroyed. */
async function closeWithin(client: pg.Client | undefined, ms: number) {
  if (!client) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), ms);
  });
  const outcome = await Promise.race([
    client.end().then(
      () => 'closed' as const,
      () => 'closed' as const,
    ),
    late,
  ]);
  clearTimeout(timer);
  if (outcome === 'late')
    (
      client as unknown as { connection?: { stream?: { destroy(): void } } }
    ).connection?.stream?.destroy();
}

async function recordCheck(
  ctx: OpsContext,
  source: { id: string; channel_id: string },
  result: { ok: boolean; stage: string; code?: string; environment: string },
) {
  await writeAudit(ctx.pool, ctx.actor, {
    action: 'source.check',
    channelId: source.channel_id,
    sourceId: source.id,
    detail: {
      environment: result.environment,
      ok: result.ok,
      stage: result.stage,
      code: result.code ?? null,
    },
  });
}
