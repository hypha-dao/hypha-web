import { createHmac } from 'node:crypto';
import type {
  RsvpEvent,
  RsvpRegistration,
} from '@hypha-platform/storage-postgres';
import { deriveInternalKey } from '../../common/server/internal-key';
import { findPrivyVerifiedEmail } from '../../common/server/privy-verified-email';
import {
  signRsvpEmailJwt,
  verifyRsvpEmailJwt,
} from '../../common/server/sign-rsvp-email-jwt';
import type { DbConfig } from '../../common/server/types';
import { localiseRsvpForm, pickRsvpLang } from '../form';
import type { MyRsvp } from '../types';
import { rsvpEmailBodySchema } from '../validation';
import {
  EMAIL_LINK_GAP_MS,
  EMAIL_LINK_MAX,
  leaveEmail,
  saveConfirmedEmail,
  startEmailLink,
  takeAccountEmail,
  undoEmailLink,
} from './mutations';
import {
  findRsvpEventById,
  findRsvpRegistration,
  findRsvpRegistrationById,
} from './queries';
import {
  fail,
  findVisibleEvent,
  formOf,
  getMyRsvp,
  type RsvpResult,
} from './rsvp';

/** The email with the link. It can reach someone who did not ask for it: nothing a guest typed. */
export type RsvpEmailLink = {
  to: string;
  /** Goes only into the email, never into an answer: it is what proves the address. */
  token: string;
  /** The event's title, in the language of the RSVP. */
  title: string;
  lang: string;
};

/** The key of one address's budget of links, over all accounts and events. Not readable back. */
export const rsvpEmailRateKey = (email: string) =>
  `rsvp.email:${createHmac('sha256', deriveInternalKey('hypha:rsvp-email-rate'))
    .update(email)
    .digest('hex')}`;

const titleOf = (event: RsvpEvent, lang: string) => {
  const form = formOf(event);
  return localiseRsvpForm(form, pickRsvpLang(form, [lang])).title;
};

/**
 * Choose where the event emails of a saved RSVP go. The sign-in's address counts at once. Another one
 * counts when its owner uses the link sent to it; until then the RSVP has none. `sub` must come
 * from a verified token. Also after the event: the organisers still send the recording.
 */
export async function setMyRsvpEmail(
  { eventSlug, sub, body }: { eventSlug: string; sub: string; body: unknown },
  {
    takeSlot,
    send,
  }: {
    /** False when this address got enough links for now. */
    takeSlot: (key: string) => Promise<boolean>;
    send: (link: RsvpEmailLink) => Promise<void>;
  },
  { db }: DbConfig,
): Promise<RsvpResult<MyRsvp>> {
  const parsed = rsvpEmailBodySchema.safeParse(body);
  if (!parsed.success) return fail('invalid_email');
  const event = await findVisibleEvent(eventSlug, { db });
  if (!event) return fail('event_not_found');
  const own = { eventId: event.id, sub };
  const registration = await findRsvpRegistration(own, { db });
  if (!registration) return fail('not_registered');

  const input = parsed.data;
  const answer = () => getMyRsvp({ eventSlug, sub }, { db });
  const account = await findPrivyVerifiedEmail(sub);
  const takeAccount = async (email: string) => {
    // Again the same one: the event details are not sent twice.
    if (registration.email !== email || registration.emailSource !== 'account')
      await takeAccountEmail({ ...own, email }, { db });
    return answer();
  };
  if ('use' in input) {
    if (!account.ok) return fail('account_lookup_failed');
    if (!account.email) return fail('no_account_email');
    return takeAccount(account.email);
  }
  const { email } = input;
  if (account.ok && account.email === email) return takeAccount(email);
  if (registration.email === email) return answer();

  const at = new Date();
  const { emailLinkCount, emailLinkSentAt } = registration;
  if (emailLinkCount >= EMAIL_LINK_MAX) return fail('email_link_max');
  if (
    emailLinkSentAt &&
    at.getTime() - emailLinkSentAt.getTime() < EMAIL_LINK_GAP_MS
  )
    return fail('email_link_too_soon');
  if (!(await takeSlot(rsvpEmailRateKey(email))))
    return fail('email_link_limit');

  const { token, nonce } = await signRsvpEmailJwt({
    registrationId: registration.id,
    email,
  });
  if (!(await startEmailLink({ ...own, nonce, at }, { db })))
    return fail('email_link_too_soon');
  try {
    await send({
      to: email,
      token,
      title: titleOf(event, registration.lang),
      lang: registration.lang,
    });
  } catch (error) {
    // Not the message: it can carry the address.
    console.error(
      'rsvp: could not send a confirmation link:',
      error instanceof Error ? error.name : 'unknown error',
    );
    await undoEmailLink({ nonce, before: registration }, { db });
    return fail('email_link_not_sent');
  }
  await leaveEmail({ nonce }, { db });
  return answer();
}

export type RsvpEmailConfirmation =
  | {
      ok: true;
      state: 'ready' | 'done';
      title: string;
      email: string;
      /** The guest also agreed to emails about future events and news. */
      contactConsent: boolean;
      /** For the page address and the emails that follow. `sub` never leaves the server. */
      guest: { eventSlug: string; sub: string };
    }
  | { ok: false; reason: 'expired' | 'invalid' };

const outcome = (
  state: 'ready' | 'done',
  event: RsvpEvent,
  registration: RsvpRegistration,
  { email, lang }: { email: string; lang: string },
): RsvpEmailConfirmation => ({
  ok: true,
  state,
  title: titleOf(event, lang),
  email,
  contactConsent: registration.contactConsentAt !== null,
  guest: { eventSlug: event.slug, sub: registration.sub },
});

/**
 * What the link from the email leads to. The link is the only proof needed: no sign-in, so it works
 * on any device. Without `confirm` nothing changes: mail scanners open links, so the page asks for a
 * press first. A link already used says so again, while its address is still the RSVP's.
 */
export async function openRsvpEmailLink(
  { token, lang, confirm }: { token: string; lang: string; confirm: boolean },
  { db }: DbConfig,
): Promise<RsvpEmailConfirmation> {
  const verified = await verifyRsvpEmailJwt(token);
  if (!verified.valid) return { ok: false, reason: verified.reason };
  const { registrationId, email, nonce } = verified.claims;
  const read = () => findRsvpRegistrationById({ id: registrationId }, { db });

  const registration = await read();
  const event =
    registration &&
    (await findRsvpEventById({ id: registration.eventId }, { db }));
  if (!registration || !event || event.status === 'draft')
    return { ok: false, reason: 'invalid' };

  const shown = { email, lang };
  if (registration.emailLinkNonce === nonce) {
    if (!confirm) return outcome('ready', event, registration, shown);
    const at = new Date();
    if (await saveConfirmedEmail({ registration, email, nonce, at }, { db }))
      return outcome('done', event, registration, shown);
  }
  // Used before, or by another request just now.
  const latest = await read();
  return latest?.emailSource === 'confirmed' && latest.email === email
    ? outcome('done', event, latest, shown)
    : { ok: false, reason: 'invalid' };
}
