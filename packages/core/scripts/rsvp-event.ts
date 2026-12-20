/**
 * Loads the form of a webinar event from a JSON file (#3086), until there is an editor. With
 * --test-space it first creates the event, with a made-up link, to try the RSVP.
 *
 * It writes only when --host repeats the database host, so a person always reads and types the
 * target. Run it without --host to check the file and see which host is set. A test event is
 * open only on a local host. Elsewhere it is a draft, which nobody can see: the script cannot tell
 * a test database from production, so a person opens it.
 *
 * Usage, from packages/core:
 *   pnpm exec tsx scripts/rsvp-event.ts --event=<slug> --form=scripts/rsvp-forms/opt-in.json
 *   ... --host=<host>                        sets the form of an existing event
 *   ... --host=<host> --test-space=<slug>    creates the test event if it is missing
 *
 * Once an event has RSVPs, a form that removes a question or an option, or changes what one
 * means, is refused. Requires BRANCH_DB_URL or DEFAULT_DB_URL in the environment.
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { rsvpFormChangeProblems, rsvpFormSchema } from '../src/rsvp/form';

const option = (name: string) =>
  process.argv
    .find((arg) => arg.startsWith(`--${name}=`))
    ?.slice(name.length + 3);

async function main() {
  const slug = option('event');
  const file = option('form');
  if (!slug || !file) throw new Error('--event and --form are required');

  const parsed = rsvpFormSchema.safeParse(
    JSON.parse(readFileSync(file, 'utf8')),
  );
  if (!parsed.success)
    throw new Error(
      `The form is not valid:\n${parsed.error.issues
        .map((issue) => `- ${issue.path.join('.')}: ${issue.message}`)
        .join('\n')}`,
    );
  const form = parsed.data;
  console.log(
    `Form: ${form.questions.length} questions, languages ${Object.keys(
      form.texts,
    ).join(', ')} (default ${form.defaultLang})`,
  );

  const url = process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL;
  if (!url)
    throw new Error(
      'db connectionString (BRANCH_DB_URL or DEFAULT_DB_URL) is not set',
    );
  const client = new pg.Client({ connectionString: url });
  if (option('host') !== client.host) {
    console.log(
      `Nothing written. The database is ${client.database} on ${client.host}. To write there: --host=${client.host}`,
    );
    return;
  }
  const testSpace = option('test-space');
  const status = ['localhost', '127.0.0.1', '::1'].includes(client.host)
    ? 'open'
    : 'draft';

  await client.connect();
  try {
    await client.query('BEGIN');
    if (testSpace) {
      const { rowCount } = await client.query(
        `INSERT INTO rsvp_events
           (slug, space_id, title, starts_at, ends_at, time_zone, join_url, status, form)
         SELECT $1, id, 'Test episode', now() + interval '7 days',
           now() + interval '7 days 75 minutes', 'Europe/Lisbon',
           'https://meet.example.com/test-episode', $4, $3
         FROM spaces WHERE slug = $2
         ON CONFLICT (slug) DO NOTHING`,
        [slug, testSpace, JSON.stringify(form), status],
      );
      if (rowCount) console.log(`Created the test event ${slug} (${status})`);
    }
    // The lock holds off new RSVPs, so none can arrive between the check and the update.
    const { rows } = await client.query(
      'SELECT id, form FROM rsvp_events WHERE slug = $1 FOR UPDATE',
      [slug],
    );
    if (!rows[0]) throw new Error(`no event or space with that slug`);
    const { rowCount: hasRsvps } = await client.query(
      'SELECT 1 FROM rsvp_registrations WHERE event_id = $1 LIMIT 1',
      [rows[0].id],
    );
    if (hasRsvps && rows[0].form) {
      const problems = rsvpFormChangeProblems(
        rsvpFormSchema.parse(rows[0].form),
        form,
      );
      if (problems.length > 0)
        throw new Error(
          `The event has RSVPs, so this form is refused:\n- ${problems.join(
            '\n- ',
          )}`,
        );
    }
    await client.query(
      'UPDATE rsvp_events SET form = $2, updated_at = now() WHERE id = $1',
      [rows[0].id, JSON.stringify(form)],
    );
    await client.query('COMMIT');
    console.log(`Saved the form of ${slug}`);
  } finally {
    // An open transaction is rolled back when the connection closes.
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
