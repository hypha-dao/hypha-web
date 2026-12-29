// Deploy-time guard (#3066): every migration in the journal must be recorded in the database
// after `migrate`, which exits successfully even when it skips one. Run from the repo root after
// installing dependencies, with BRANCH_DB_URL or DEFAULT_DB_URL set.
//
// Gaps are a warning, or an error with FAIL_ON_GAPS=true. Not being able to read the database is
// always a warning: `migrate` ran against it just before, so this is a passing problem.
// Prints only journal tags and timestamps: never the connection string or database rows.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PACKAGE = 'packages/storage-postgres';

// Migrations that production skipped, each mapped to the later migration that re-applies it.
// A skipped entry is never recorded, so it counts as applied once its replacement is. A PR that
// repairs a skipped migration adds it here (README, "Migration ordering").
const REPLACED = {
  '0132_space_theme': '0134_space_theme_reapply',
  '0137_control_plane_audit_update_actions':
    '0139_control_plane_audit_update_actions_reapply',
};

export function findGaps(entries, recorded) {
  const applied = new Set(recorded.map(Number));
  const isApplied = (entry) => entry !== undefined && applied.has(entry.when);
  return entries.filter(
    (entry) =>
      !isApplied(entry) &&
      !isApplied(entries.find((other) => other.tag === REPLACED[entry.tag])),
  );
}

async function readRecorded(connectionString) {
  // `pg` is a dependency of the storage package, not of the repo root.
  const require = createRequire(path.resolve(PACKAGE, 'package.json'));
  const { Client } = require('pg');
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 15_000,
    query_timeout: 15_000,
  });
  await client.connect();
  try {
    const { rows } = await client.query(
      'select created_at from drizzle.__drizzle_migrations',
    );
    return rows.map((row) => row.created_at);
  } finally {
    await client.end();
  }
}

async function main() {
  const fail = process.env.FAIL_ON_GAPS === 'true';
  const report = (message) => {
    console.log(`::${fail ? 'error' : 'warning'}::${message}`);
    if (fail) process.exitCode = 1;
  };

  let recorded;
  const { entries } = JSON.parse(
    fs.readFileSync(`${PACKAGE}/migrations/meta/_journal.json`, 'utf8'),
  );
  try {
    const url = process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL;
    if (!url) throw Object.assign(new Error(), { code: 'NO_DB_URL' });
    recorded = await readRecorded(url);
  } catch (error) {
    // Only the code: driver messages can name the database host.
    console.log(
      `::warning::Could not read the applied migrations (${
        error.code ?? 'unknown error'
      }).`,
    );
    return;
  }

  const gaps = findGaps(entries, recorded);
  if (gaps.length === 0) {
    console.log(`All ${entries.length} migrations are recorded as applied.`);
    return;
  }
  const list = gaps
    .map((entry) => `${entry.tag} (when ${entry.when})`)
    .join(', ');
  report(
    `${gaps.length} migration(s) in the journal are not recorded in the database: ${list}. ` +
      'Add a new idempotent migration for each; see "Migration ordering" in ' +
      'packages/storage-postgres/README.md.',
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
