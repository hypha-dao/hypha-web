import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HYPHA_CHANNEL_ID } from '../client-profiles';

/**
 * Guard (#2781): `client_profiles` rows are written in a few known places only, so every write
 * keeps the profile and the AS client in step: the AS hooks (default profiles of the clients the
 * library registers itself, and the purge of unused registered clients), the backfill migration,
 * and the ops commands (the two ops files below). Reading is not guarded. Tests are not scanned.
 * A new writer must be added here on purpose, with a reason.
 */
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const WRITERS = new Set<string>([
  // AS: default profile of metadata-document and dynamically registered clients.
  'packages/auth-server/src/client-profiles.ts',
  // AS: the purge deletes the profiles of the registered clients it deletes.
  'packages/auth-server/src/registration.ts',
  // Ops script: `client create` and `client classify` write the profile with the AS row.
  'packages/auth-server/src/ops/clients.ts',
  // Ops script: the one place a client's state changes (client commands, a channel's cascade
  // revoke, `reconcile --fix`), profile and AS row together.
  'packages/auth-server/src/ops/client-state.ts',
  // Backfill of existing clients.
  'packages/storage-postgres/migrations/0112_backfill_client_links_profiles.sql',
]);

/** Raw SQL writes, and Drizzle writes through the `clientProfiles` table object. */
const WRITE = new RegExp(
  [
    String.raw`\binsert\s+into\s+(?:"?\w+"?\.)?"?client_profiles"?`,
    String.raw`\bupdate\s+(?:"?\w+"?\.)?"?client_profiles"?`,
    String.raw`\bdelete\s+from\s+(?:"?\w+"?\.)?"?client_profiles"?`,
    String.raw`\btruncate\s+(?:table\s+)?[^;]*"?client_profiles"?`,
    String.raw`\.(?:insert|update|delete)\(\s*(?:\w+\.)?clientProfiles\b`,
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

describe('client_profiles writers guard', () => {
  it('only the listed files write client_profiles', () => {
    const writers = candidateFiles().filter((file) =>
      WRITE.test(readFileSync(path.join(REPO_ROOT, file), 'utf8')),
    );
    expect(writers.sort()).toEqual([...WRITERS].sort());
  });

  it('recognises raw SQL and Drizzle writes, not reads', () => {
    expect(WRITE.test('insert into client_profiles (client_id)')).toBe(true);
    expect(WRITE.test('DELETE FROM "client_profiles" p')).toBe(true);
    expect(WRITE.test('update client_profiles set status')).toBe(true);
    expect(WRITE.test('db.insert(clientProfiles).values(x)')).toBe(true);
    expect(WRITE.test('tx.update(schema.clientProfiles)')).toBe(true);
    expect(WRITE.test('INSERT INTO public.client_profiles (client_id)')).toBe(
      true,
    );
    expect(WRITE.test('update "public"."client_profiles" set status')).toBe(
      true,
    );
    expect(WRITE.test('delete from public.client_profiles')).toBe(true);
    expect(WRITE.test('select * from client_profiles')).toBe(false);
    expect(WRITE.test('.from(clientProfiles)')).toBe(false);
  });

  it('the AS writes the Hypha channel id that migration 0108 creates', () => {
    const migration = readFileSync(
      path.join(
        REPO_ROOT,
        'packages/storage-postgres/migrations/0108_channels_client_registry.sql',
      ),
      'utf8',
    );
    const schema = readFileSync(
      path.join(REPO_ROOT, 'packages/storage-postgres/src/schema/channels.ts'),
      'utf8',
    );
    expect(migration).toContain(`'${HYPHA_CHANNEL_ID}', 'hypha'`);
    expect(schema).toContain(HYPHA_CHANNEL_ID);
  });
});
