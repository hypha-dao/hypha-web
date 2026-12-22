/**
 * Creates or changes a webinar event from one JSON file (#3086), until there is a screen. To
 * edit, open or close an event, change its file and run this again. `rsvp-events/example.json`
 * shows the format. A real file holds the join link, so keep it out of the repo.
 *
 * Usage, from packages/core:
 *   pnpm exec tsx scripts/rsvp-event.ts --file=<event.json>                shows what would change
 *   pnpm exec tsx scripts/rsvp-event.ts --file=<event.json> --host=<host>  writes it
 *
 * It writes only when --host repeats the database host, so a person always reads and types the
 * target. Questions and options cannot be removed while the event is open, nor once it has
 * RSVPs. Requires BRANCH_DB_URL or DEFAULT_DB_URL in the environment.
 */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import pg from 'pg';
import {
  rsvpEventChangeProblems,
  rsvpScaleProblems,
  rsvpEventFileSchema,
  type RsvpEventFile,
} from '../src/rsvp/event-file';
import { rsvpFormSchema } from '../src/rsvp/form';

const option = (name: string) =>
  process.argv
    .find((arg) => arg.startsWith(`--${name}=`))
    ?.slice(name.length + 3);

const list = (problems: string[]) => problems.map((p) => `\n- ${p}`).join('');

function readEvent(file: string): RsvpEventFile {
  const parsed = rsvpEventFileSchema.safeParse(
    JSON.parse(readFileSync(file, 'utf8')),
  );
  if (!parsed.success)
    throw new Error(
      `The file is not valid:${list(
        parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      )}`,
    );
  return parsed.data;
}

/** The ids of these slugs, in order. */
async function idsOf(
  client: pg.Client,
  table: 'spaces' | 'people',
  slugs: string[],
): Promise<number[]> {
  const { rows } = await client.query<{ id: number; slug: string }>(
    `SELECT id, slug FROM ${table} WHERE slug = ANY($1)`,
    [slugs],
  );
  return slugs.map((slug) => {
    const row = rows.find((found) => found.slug === slug);
    if (!row) throw new Error(`Not found in ${table}: ${slug}`);
    return row.id;
  });
}

/** The columns of the event, as the file wants them. */
async function columnsOf(client: pg.Client, event: RsvpEventFile) {
  const [spaceId] = await idsOf(client, 'spaces', [event.space]);
  return {
    space_id: spaceId,
    title: event.title,
    starts_at: event.startsAt,
    ends_at: event.endsAt,
    time_zone: event.timeZone,
    join_url: event.joinUrl,
    organiser_person_ids: await idsOf(client, 'people', event.organisers),
    status: event.status,
    form: event.form,
  };
}
type Columns = Awaited<ReturnType<typeof columnsOf>>;

/** For the terminal. The join link and the form are only named. */
function show(column: string, value: unknown, timeZone: string): string {
  if (value === null || value === undefined) return 'none';
  if (column === 'join_url') return '(link)';
  if (column === 'form') return '(form)';
  if (value instanceof Date)
    return `${value.toLocaleString('en-GB', { timeZone })} (${timeZone})`;
  return Array.isArray(value) ? `[${value.join(', ')}]` : String(value);
}

async function main() {
  const file = option('file');
  if (!file) throw new Error('--file is required');
  const event = readEvent(file);

  const url = process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL;
  if (!url)
    throw new Error(
      'db connectionString (BRANCH_DB_URL or DEFAULT_DB_URL) is not set',
    );
  const client = new pg.Client({ connectionString: url });
  const typedHost = option('host');
  if (typedHost !== undefined && typedHost !== client.host)
    throw new Error(`The database host is ${client.host}, not ${typedHost}`);
  const write = typedHost !== undefined;

  await client.connect();
  try {
    await client.query(write ? 'BEGIN' : 'BEGIN READ ONLY');
    const next = await columnsOf(client, event);
    // The lock holds off new RSVPs, so none can arrive between the check and the update.
    const { rows } = await client.query(
      `SELECT e.*, s.slug AS space
       FROM rsvp_events e JOIN spaces s ON s.id = e.space_id
       WHERE e.slug = $1 ${write ? 'FOR UPDATE OF e' : ''}`,
      [event.slug],
    );
    const current = rows[0];
    const currentForm = current?.form
      ? rsvpFormSchema.parse(current.form)
      : null;
    const scales = rsvpScaleProblems(event.form, currentForm);
    if (scales.length > 0)
      throw new Error(`${event.slug} cannot be saved:${list(scales)}`);
    if (current) {
      const { rowCount } = await client.query(
        'SELECT 1 FROM rsvp_registrations WHERE event_id = $1 LIMIT 1',
        [current.id],
      );
      const problems = rsvpEventChangeProblems(
        {
          space: current.space,
          status: current.status,
          form: currentForm,
          hasRsvps: Boolean(rowCount),
        },
        event,
      );
      if (problems.length > 0)
        throw new Error(`${event.slug} cannot change:${list(problems)}`);
    }

    const changed = (Object.keys(next) as (keyof Columns)[]).filter(
      (column) => !current || !isDeepStrictEqual(current[column], next[column]),
    );
    console.log(
      `${current ? 'Change' : 'Create'} ${event.slug}, in ${
        client.database
      } on ${client.host}:`,
    );
    for (const column of changed) {
      const before =
        current && show(column, current[column], current.time_zone);
      const after = show(column, next[column], event.timeZone);
      console.log(
        `  ${column}: ${
          before === after
            ? 'changed'
            : before
            ? `${before} -> ${after}`
            : after
        }`,
      );
    }
    if (changed.length === 0) return console.log('  nothing');
    if (!write)
      return console.log(`Nothing written. To write: --host=${client.host}`);

    const values = changed.map((column) =>
      column === 'form' ? JSON.stringify(next.form) : next[column],
    );
    if (current) {
      const set = changed.map((column, index) => `${column} = $${index + 2}`);
      await client.query(
        `UPDATE rsvp_events SET ${set.join(
          ', ',
        )}, updated_at = now() WHERE id = $1`,
        [current.id, ...values],
      );
    } else {
      const places = changed.map((_, index) => `$${index + 2}`);
      await client.query(
        `INSERT INTO rsvp_events (slug, ${changed.join(
          ', ',
        )}) VALUES ($1, ${places.join(', ')})`,
        [event.slug, ...values],
      );
    }
    await client.query('COMMIT');
    console.log('Written.');
  } finally {
    // An open transaction is rolled back when the connection closes.
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
