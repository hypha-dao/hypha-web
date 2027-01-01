import type { LocalisedRsvpQuestion } from './form';

/** The time zone of the guest's browser, sent with their own requests, for the times in emails. */
export const RSVP_TIME_ZONE_HEADER = 'X-Time-Zone';

export const RSVP_ATTENDANCE_OPTIONS = ['live', 'recording', 'both'] as const;
export type RsvpAttendanceOption = (typeof RSVP_ATTENDANCE_OPTIONS)[number];

/** `ended` is worked out from the end time; it is not stored. Drafts are never shown. */
export type RsvpEventState = 'open' | 'closed' | 'ended';

export type RsvpAnswers = Record<string, string | number | string[]>;

/** What anyone may read. It never carries the join link. */
export type PublicRsvpEvent = {
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  state: RsvpEventState;
  /** The language of `title` and `questions`: a wanted one, else the form's default. */
  lang: string;
  availableLangs: string[];
  /** Sent back with the RSVP. It changes when the form does, texts included. */
  formVersion: string;
  questions: LocalisedRsvpQuestion[];
  /** The text of the participants consent. Null when the event does not ask for it. */
  participantsConsent: string | null;
};

/**
 * `account`: the sign-in's address. `confirmed`: another one, proven. Without an address: `waiting`
 * for the link to be used, `expired` when it was not used in time, or `none`.
 */
export type RsvpEmailStatus =
  | 'account'
  | 'confirmed'
  | 'waiting'
  | 'expired'
  | 'none';

/** The signed-in account's own RSVP. */
export type MyRsvpRegistration = {
  /** Where the event emails go. Null until there is an address the guest proved to own. */
  email: string | null;
  emailStatus: RsvpEmailStatus;
  firstName: string;
  lastName: string | null;
  attendance: RsvpAttendanceOption;
  answers: RsvpAnswers;
  contactConsent: boolean;
  participantsConsent: boolean;
  createdAt: string;
  updatedAt: string;
};

/** Ways to put the event in the guest's calendar, with the join link if they come live. */
export type RsvpCalendar = {
  googleUrl: string;
  /** An `.ics` file on this site. The path is signed: it opens without signing in. */
  icsPath: string;
};

export type MyRsvp = {
  /** False while the account has no Hypha profile: the page then asks for the name. */
  hasProfile: boolean;
  /** May export the RSVPs. The server checks it again when they do. */
  isOrganiser: boolean;
  registration: MyRsvpRegistration | null;
  /** Null without a registration, for the recording only, or while the event has no link yet. */
  joinUrl: string | null;
  /** Null without a registration, and once the event has ended. */
  calendar: RsvpCalendar | null;
  /** The person's own `ref`. Null without a registration or a profile. */
  inviteCode: string | null;
};

export type RsvpErrorCode =
  | 'event_not_found'
  | 'rsvp_closed'
  | 'event_ended'
  | 'form_changed'
  | 'invalid_rsvp'
  | 'name_required'
  | 'account_lookup_failed'
  | 'not_registered'
  | 'invalid_email'
  | 'no_account_email'
  | 'email_link_too_soon'
  | 'email_link_limit'
  | 'email_link_max'
  | 'email_link_not_sent'
  | 'not_organiser';

export type RsvpIssue = { path: string; message: string };
