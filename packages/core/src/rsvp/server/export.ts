import type { DbConfig } from '../../common/server/types';
import { getAbsoluteAppUrl } from '../../common/server/get-app-url';
import { rsvpExportCsv } from '../export-csv';
import { findRsvpPerson, listRsvpsForExport } from './queries';
import { fail, findVisibleEvent, formOf, isOrganiser } from './rsvp';
import type { RsvpResult } from './rsvp';

export type RsvpExport = {
  csv: string;
  filename: string;
  /** For the log: who exported, and how much. */
  personId: number;
  rows: number;
};

const profileUrl = (slug: string | null) =>
  slug ? getAbsoluteAppUrl(`/en/profile/${encodeURIComponent(slug)}`) : null;

/**
 * Every RSVP of an event, for its organisers only. `sub` must come from a verified token. Nothing
 * about the guests is read before the organiser is checked.
 */
export async function getRsvpExport(
  { eventSlug, sub }: { eventSlug: string; sub: string },
  { db }: DbConfig,
): Promise<RsvpResult<RsvpExport>> {
  const [event, person] = await Promise.all([
    findVisibleEvent(eventSlug, { db }),
    findRsvpPerson({ sub }, { db }),
  ]);
  if (!event) return fail('event_not_found');
  if (!person || !isOrganiser(event, person)) return fail('not_organiser');

  const found = await listRsvpsForExport({ eventId: event.id }, { db });
  const csv = rsvpExportCsv(
    formOf(event),
    found.map(
      ({
        profileSlug,
        hasProfile,
        isNew,
        referrerSlug,
        emailLinkNonce,
        ...registration
      }) => ({
        ...registration,
        emailWaiting: emailLinkNonce !== null,
        profileUrl: profileUrl(profileSlug),
        member: !hasProfile ? 'no profile yet' : isNew ? 'new' : 'existing',
        referrerUrl: profileUrl(referrerSlug),
      }),
    ),
  );
  const day = new Date().toISOString().slice(0, 10);
  return {
    ok: true,
    value: {
      csv,
      filename: `rsvps-${event.slug}-${day}.csv`,
      personId: person.id,
      rows: found.length,
    },
  };
}
