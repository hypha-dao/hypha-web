import {
  decryptPersonalData,
  encryptPersonalData,
} from '../../common/server/encrypt-personal-data';

/** An RSVP is one row per event and account: an address copied to another row cannot be read. */
type Owner = { eventId: number; sub: string };

const placeOf = ({ eventId, sub }: Owner) => ({
  purpose: 'hypha:rsvp-email',
  owner: `${eventId}:${sub}`,
});

export const storedEmail = (email: string | null, owner: Owner) =>
  email === null ? null : encryptPersonalData(email, placeOf(owner));

/**
 * The row with its address readable. Only the queries and mutations see the stored one. An address
 * that cannot be read counts as none, so the guest is asked for it and the RSVP still works.
 */
export function withReadableEmail<T extends Owner & { email: string | null }>(
  row: T,
): T {
  if (row.email === null) return row;
  const email = decryptPersonalData(row.email, placeOf(row));
  if (email === null)
    console.error('rsvp: a stored email could not be read and counts as none');
  return { ...row, email };
}
