import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OpsError, writeAudit } from '../ops';
import * as c from '../ops/constants';
import { hashClientSecret } from '../ops';
import { withoutTimeoutParams } from '../ops/sources';

/** #2781 PR 3: checks that need no database. */
describe('check timeouts', () => {
  it('a stored URL cannot replace the check timeouts', () => {
    const url = withoutTimeoutParams(
      'postgresql://u:p@h.example/db?query_timeout=600000&sslmode=require&connect_timeout=99',
    );
    expect(url).toContain('sslmode=require');
    expect(url).not.toContain('timeout');
  });
});

const SCHEMA = path.resolve(__dirname, '../../../storage-postgres/src/schema');
const schema = (file: string) => readFileSync(path.join(SCHEMA, file), 'utf8');
const listOf = (source: string, name: string) => {
  const m = source.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`));
  if (!m) throw new Error(`${name} not found`);
  return m[1]!
    .split(',')
    .map((v) => v.trim().replace(/'/g, ''))
    .filter(Boolean);
};
const patternOf = (source: string, name: string) =>
  source.match(new RegExp(`export const ${name} = /(.*)/;`))![1];

describe('ops constants mirror the schema', () => {
  it('lists and patterns match the Drizzle schema (which a test ties to the migrations)', () => {
    expect(c.CHANNEL_STATUSES).toEqual(
      listOf(schema('channels.ts'), 'CHANNEL_STATUSES'),
    );
    expect(c.CLIENT_PROFILE_KINDS).toEqual(
      listOf(schema('client-profiles.ts'), 'CLIENT_PROFILE_KINDS'),
    );
    expect(c.CLIENT_PROFILE_STATUSES).toEqual(
      listOf(schema('client-profiles.ts'), 'CLIENT_PROFILE_STATUSES'),
    );
    expect(c.SOURCE_LEVELS).toEqual(
      listOf(schema('channel-sources.ts'), 'CHANNEL_SOURCE_LEVELS'),
    );
    expect(c.SOURCE_PROVIDERS).toEqual(
      listOf(schema('channel-sources.ts'), 'CHANNEL_SOURCE_PROVIDERS'),
    );
    expect(c.CHANNEL_SLUG_PATTERN.source).toBe(
      patternOf(schema('channels.ts'), 'CHANNEL_SLUG_PATTERN'),
    );
    expect(c.RESERVED_CHANNEL_SLUGS).toEqual(
      listOf(schema('channels.ts'), 'RESERVED_CHANNEL_SLUGS'),
    );
    expect(c.CHANNEL_SHARE_STATUSES).toEqual(
      listOf(schema('channel-shares.ts'), 'CHANNEL_SHARE_STATUSES'),
    );
    expect(c.SHARE_CEILING_SCOPES).toEqual(
      listOf(schema('channel-shares.ts'), 'CHANNEL_SHARE_CEILING_SCOPES'),
    );
    expect(c.SOURCE_ENVIRONMENT_PATTERN.source).toBe(
      patternOf(schema('channel-sources.ts'), 'SOURCE_ENVIRONMENT_PATTERN'),
    );
    expect(c.DEFAULT_SOURCE_ENVIRONMENT).toBe('production');
  });

  it('every audit action the ops code writes is in the closed list of the schema', () => {
    const allowed = listOf(
      schema('control-plane-audit.ts'),
      'CONTROL_PLANE_AUDIT_ACTIONS',
    );
    const opsDir = path.resolve(__dirname, '../ops');
    const used = new Set<string>();
    for (const file of [
      'channels.ts',
      'clients.ts',
      'grants.ts',
      'resources.ts',
      'shares.ts',
      'sources.ts',
      'operations.ts',
      'reconcile.ts',
    ])
      for (const m of readFileSync(path.join(opsDir, file), 'utf8').matchAll(
        /action: '([a-z.]+)'/g,
      ))
        used.add(m[1]!);
    for (const m of readFileSync(
      path.join(opsDir, 'clients.ts'),
      'utf8',
    ).matchAll(/'(client\.[a-z]+)'/g))
      used.add(m[1]!);
    // Grant audits name their action by a variable in places, and channel revoke passes its own.
    for (const file of ['grants.ts', 'channels.ts'])
      for (const m of readFileSync(path.join(opsDir, file), 'utf8').matchAll(
        /'((?:grant|channel)\.[a-z]+)'/g,
      ))
        used.add(m[1]!);
    // The resource switch names its action by a condition.
    for (const m of readFileSync(
      path.join(opsDir, 'resources.ts'),
      'utf8',
    ).matchAll(/'(resource\.[a-z]+)'/g))
      used.add(m[1]!);
    for (const action of [
      'resource.disable',
      'resource.enable',
      'channel.resource',
      'grant.create',
      'grant.approve',
      'grant.ceiling',
      'grant.suspend',
      'grant.reactivate',
      'grant.revoke',
      'share.create',
      'share.end',
      'include.add',
      'include.remove',
      'operation.settle',
      'operation.purge',
    ])
      expect(used, action).toContain(action);
    expect(used.size).toBeGreaterThan(10);
    for (const action of used) expect(allowed, action).toContain(action);
    const typed = readFileSync(path.join(opsDir, 'audit.ts'), 'utf8');
    for (const action of allowed)
      expect(typed, action).toContain(`'${action}'`);
  });
});

describe('audit rows never hold a secret', () => {
  const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
  it.each([
    'secret',
    'clientSecret',
    'password',
    'accessToken',
    'connectionString',
    'dbUrl',
    'privateKey',
    'payload',
    'ciphertext',
  ])('refuses a detail key like %s', async (key) => {
    await expect(
      writeAudit(db, 'a', { action: 'client.create', detail: { [key]: 'x' } }),
    ).rejects.toBeInstanceOf(OpsError);
    await expect(
      writeAudit(db, 'a', {
        action: 'client.create',
        detail: { nested: { deep: [{ [key]: 'x' }] } },
      }),
    ).rejects.toBeInstanceOf(OpsError);
  });
  it('accepts facts: slugs, kinds, counts, key ids', async () => {
    await expect(
      writeAudit(db, 'a', {
        action: 'source.add',
        detail: { slug: 'x', keyId: 'app1', tier: 'app', redirectUriCount: 2 },
      }),
    ).resolves.toBeUndefined();
  });
});

describe('client secret hash', () => {
  it('is SHA-256, base64url, unpadded (the library default)', () => {
    expect(hashClientSecret('abc')).toBe(
      'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0',
    );
    expect(hashClientSecret('')).not.toContain('=');
  });
});
