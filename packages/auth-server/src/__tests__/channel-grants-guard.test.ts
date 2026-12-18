import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GRANT_CEILING_SCOPES } from '../channel-grants';
import { AUTH_SERVER_SCOPES } from '../config';
import { HYPHA_CHANNEL_ID } from '../client-profiles';

/**
 * Guard (#2781 PR 3b): `channel_client_grants` rows are written in a few known places only, so a
 * grant and the client's resource links stay in step: the AS hooks (the own-channel grant of the
 * clients the library registers itself, and the purge of unused registered clients), the ops
 * grant commands and client revoke, and migration 0115 (table and backfill). Reading is not guarded. Tests and the
 * test harness are not scanned. A new writer must be added here on purpose, with a reason.
 */
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const WRITERS = new Set<string>([
  // AS: the own-channel grant of metadata-document and dynamically registered clients.
  'packages/auth-server/src/channel-grants.ts',
  // AS: the purge deletes the grants of the registered clients it deletes.
  'packages/auth-server/src/registration.ts',
  // Ops script: every grant command, and the grants a channel revoke or client create makes.
  'packages/auth-server/src/ops/grants.ts',
  // Ops script: a revoked client's grants are revoked with it, on every channel.
  'packages/auth-server/src/ops/client-state.ts',
  // The table, and the backfill of one grant per existing client.
  'packages/storage-postgres/migrations/0115_channel_client_grants.sql',
]);

/** Raw SQL writes, and Drizzle writes through the `channelClientGrants` table object. */
const WRITE = new RegExp(
  [
    String.raw`\binsert\s+into\s+(?:"?\w+"?\.)?"?channel_client_grants"?`,
    String.raw`\bupdate\s+(?:"?\w+"?\.)?"?channel_client_grants"?`,
    String.raw`\bdelete\s+from\s+(?:"?\w+"?\.)?"?channel_client_grants"?`,
    String.raw`\btruncate\s+(?:table\s+)?[^;]*"?channel_client_grants"?`,
    String.raw`\.(?:insert|update|delete)\(\s*(?:\w+\.)?channelClientGrants\b`,
  ].join('|'),
  'i',
);

function candidateFiles(): string[] {
  return (
    execFileSync(
      'git',
      // Untracked files too, so a new writer is caught before it is committed.
      [
        'ls-files',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        'packages',
        'apps',
      ],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    )
      .split('\n')
      .filter((file) => /\.(ts|tsx|mts|mjs|js|sql)$/.test(file))
      // A tracked file deleted but not yet staged is still listed: skip what is not on disk.
      .filter((file) => existsSync(path.join(REPO_ROOT, file)))
      .filter(
        (file) =>
          !file.includes('/__tests__/') &&
          !/\.(test|spec)\.[a-z]+$/.test(file) &&
          !file.includes('/testing/'),
      )
  );
}

describe('channel_client_grants writers guard', () => {
  it('only the listed files write channel_client_grants', () => {
    const writers = candidateFiles().filter((file) =>
      WRITE.test(readFileSync(path.join(REPO_ROOT, file), 'utf8')),
    );
    expect(writers.sort()).toEqual([...WRITERS].sort());
  });

  it('recognises raw SQL and Drizzle writes, not reads', () => {
    expect(WRITE.test('insert into channel_client_grants (channel_id)')).toBe(
      true,
    );
    expect(WRITE.test('DELETE FROM "channel_client_grants" g')).toBe(true);
    expect(WRITE.test('update public.channel_client_grants set status')).toBe(
      true,
    );
    expect(WRITE.test('db.insert(channelClientGrants).values(x)')).toBe(true);
    expect(WRITE.test('tx.update(schema.channelClientGrants)')).toBe(true);
    expect(WRITE.test('select * from channel_client_grants')).toBe(false);
    expect(WRITE.test('.from(channelClientGrants)')).toBe(false);
  });

  it('the ceiling vocabulary is the issued scopes, as the latest CHECK (migration 0131) has it', () => {
    expect([...GRANT_CEILING_SCOPES]).toEqual([...AUTH_SERVER_SCOPES]);
    const migration = readFileSync(
      path.join(
        REPO_ROOT,
        'packages/storage-postgres/migrations/0131_pipeline_write_scope_ceiling.sql',
      ),
      'utf8',
    );
    const check = migration.match(/"scope_ceiling" <@ ARRAY\[([^\]]+)\]/);
    expect(check).not.toBeNull();
    const listed = [...check![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(listed.sort()).toEqual([...AUTH_SERVER_SCOPES].sort());
  });

  it('migration 0115 keys space grants by channel, existing rows on the Hypha channel', () => {
    const migration = readFileSync(
      path.join(
        REPO_ROOT,
        'packages/storage-postgres/migrations/0115_channel_client_grants.sql',
      ),
      'utf8',
    );
    for (const table of ['as_client_grant', 'as_client_grant_space'])
      expect(migration).toContain(
        `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "channel_id" uuid NOT NULL DEFAULT '${HYPHA_CHANNEL_ID}'`,
      );
  });
});
