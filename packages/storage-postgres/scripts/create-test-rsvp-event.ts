/**
 * Creates an open webinar event with a made-up title and link, to try the RSVP locally (#3086).
 * Never run it against production. It writes only when --host repeats the database host, so a
 * person always reads and types the target. Run it without --host to see which host is set.
 *
 * Usage:
 *   pnpm exec tsx scripts/create-test-rsvp-event.ts
 *   pnpm exec tsx scripts/create-test-rsvp-event.ts --host=localhost --space=<space slug>
 *
 * Optional: --slug=<event slug> (default `test-episode`). An event with that slug is left as it is.
 * Requires BRANCH_DB_URL or DEFAULT_DB_URL, read the same way as `migrate`.
 */
import { Client } from 'pg';

const option = (name: string) =>
  process.argv
    .find((arg) => arg.startsWith(`--${name}=`))
    ?.slice(name.length + 3);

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
  if (process.env.VERCEL_ENV === 'production')
    throw new Error('refused: this is a production environment');

  const client = new Client({ connectionString: url });
  const space = option('space');
  if (option('host') !== client.host || !space) {
    console.log(
      `Nothing written. The database is ${client.database} on ${client.host}.\n` +
        `If that is a test database: --host=${client.host} --space=<space slug>`,
    );
    return;
  }

  const slug = option('slug') ?? 'test-episode';
  await client.connect();
  try {
    const found = await client.query('SELECT id FROM spaces WHERE slug = $1', [
      space,
    ]);
    if (!found.rowCount) throw new Error(`no space with the slug ${space}`);
    const { rowCount } = await client.query(
      `INSERT INTO rsvp_events
         (slug, space_id, title, starts_at, ends_at, time_zone, join_url, status)
       VALUES ($1, $2, 'Test episode', now() + interval '7 days',
         now() + interval '7 days 75 minutes', 'Europe/Lisbon',
         'https://meet.example.com/test-episode', 'open')
       ON CONFLICT (slug) DO NOTHING`,
      [slug, found.rows[0].id],
    );
    console.log(
      rowCount ? `Created the event ${slug}` : `${slug} exists: left as it is`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
