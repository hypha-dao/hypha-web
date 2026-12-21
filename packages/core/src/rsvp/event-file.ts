import { z } from 'zod';
import { rsvpFormChangeProblems, rsvpFormSchema, type RsvpForm } from './form';

/**
 * An RSVP event as one JSON file (#3086), for `scripts/rsvp-event.ts` until there is a screen.
 * A real file holds the join link, so it stays out of the repo.
 */

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

/** With its offset, so the moment never depends on the machine that loads the file. */
const momentSchema = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

export const rsvpEventFileSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
    /** The space's slug. */
    space: z.string().min(1),
    /** For the organisers. Guests see the title of their language, in `form`. */
    title: z.string().trim().min(1).max(200),
    startsAt: momentSchema,
    endsAt: momentSchema,
    timeZone: z.string().refine(isTimeZone, 'is not a known time zone'),
    joinUrl: z
      .string()
      .url()
      .startsWith('https://', 'must start with https://')
      .nullable(),
    /** Profile slugs. */
    organisers: z.array(z.string().min(1)),
    status: z.enum(['draft', 'open', 'closed']),
    form: rsvpFormSchema,
  })
  .strict()
  .refine((event) => event.endsAt > event.startsAt, {
    path: ['endsAt'],
    message: 'must be after startsAt',
  });

export type RsvpEventFile = z.infer<typeof rsvpEventFileSchema>;

/**
 * Why a file cannot replace the stored event. A guest may be sending answers to the form they
 * see, so a question or an option only goes away while nobody can: before the event opens, or
 * once it has been closed for a while without any RSVP.
 */
export function rsvpEventChangeProblems(
  current: {
    space: string;
    status: RsvpEventFile['status'];
    form: RsvpForm | null;
    hasRsvps: boolean;
    /** Unchanged for long enough that no request that saw it open is still running. */
    settled: boolean;
  },
  next: Pick<RsvpEventFile, 'space' | 'status' | 'form'>,
): string[] {
  const problems: string[] = [];
  if (current.space !== next.space)
    problems.push(`it belongs to the space ${current.space}`);
  if (current.status !== 'draft' && next.status === 'draft')
    problems.push('it was already open, so it can be closed but not a draft');

  const reason = current.hasRsvps
    ? 'it has RSVPs'
    : current.status === 'open'
    ? 'it is open: close it first, without changing the form'
    : current.status === 'closed' && !current.settled
    ? 'it changed less than a minute ago: try again shortly'
    : null;
  if (reason && current.form)
    for (const change of rsvpFormChangeProblems(current.form, next.form))
      problems.push(`${change}, but ${reason}`);
  return problems;
}
