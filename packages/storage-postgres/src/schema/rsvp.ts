import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import { people } from './people';
import { sqlLiteralList } from './shared';
import { spaces } from './space';
import { spaceScheduledItems } from './space-scheduled-item';

/**
 * Webinar RSVP (#3086). Named `rsvp_*` because `events` is the activity log.
 * RLS is on with no policies: these tables hold personal data and the join link, so only the
 * server reads them, over the owner connection, and each route decides what it returns.
 */

/** Closed lists; a new value needs a migration that widens the CHECK. */
export const RSVP_EVENT_STATUSES = ['draft', 'open', 'closed'] as const;
export type RsvpEventStatus = (typeof RSVP_EVENT_STATUSES)[number];

export const RSVP_ATTENDANCES = ['live', 'recording', 'both'] as const;
export type RsvpAttendance = (typeof RSVP_ATTENDANCES)[number];

/** `account`: from the sign-in. `confirmed`: another address, proven with the link sent to it. */
export const RSVP_EMAIL_SOURCES = ['account', 'confirmed'] as const;
export type RsvpEmailSource = (typeof RSVP_EMAIL_SOURCES)[number];

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const rsvpEvents = pgTable(
  'rsvp_events',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull(),
    /** Restrict: deleting a space never deletes its guests' registrations silently. */
    spaceId: integer('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'restrict' }),
    /** For the organisers. Guests see the title of their language, in `form`. */
    title: text('title').notNull(),
    startsAt: timestamptz('starts_at').notNull(),
    endsAt: timestamptz('ends_at').notNull(),
    /** IANA name, for display. */
    timeZone: text('time_zone').notNull(),
    /** Returned only to an account with a registration for the event. */
    joinUrl: text('join_url'),
    status: text('status').$type<RsvpEventStatus>().notNull().default('draft'),
    /**
     * The questions and their texts per language (`RsvpForm` in core, which validates it).
     * Only a draft may have none.
     */
    form: jsonb('form').$type<unknown>(),
    organiserPersonIds: integer('organiser_person_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
    scheduledItemId: integer('scheduled_item_id').references(
      () => spaceScheduledItems.id,
      { onDelete: 'set null' },
    ),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('rsvp_events_slug_unique').on(table.slug),
    index('rsvp_events_space_id_idx').on(table.spaceId),
    check(
      'rsvp_events_slug_check',
      sql`${table.slug} ~ '^[a-z0-9][a-z0-9-]{0,79}$'`,
    ),
    check(
      'rsvp_events_status_check',
      sql`${table.status} IN (${sqlLiteralList(RSVP_EVENT_STATUSES)})`,
    ),
    check(
      'rsvp_events_form_check',
      sql`${table.status} = 'draft' OR ${table.form} IS NOT NULL`,
    ),
    check('rsvp_events_dates_check', sql`${table.endsAt} > ${table.startsAt}`),
  ],
).enableRLS();

export const rsvpRegistrations = pgTable(
  'rsvp_registrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventId: integer('event_id')
      .notNull()
      .references(() => rsvpEvents.id, { onDelete: 'restrict' }),
    /** The Privy account id. The RSVP belongs to it, also before a profile exists. */
    sub: text('sub').notNull(),
    /** Null until the account has a Hypha profile. */
    personId: integer('person_id').references(() => people.id, {
      onDelete: 'set null',
    }),
    /**
     * Where the event emails go, encrypted by the app (`encryptPersonalData` in core). Only an
     * address the guest proved to own, never one they only typed. Null until there is one.
     */
    email: text('email'),
    emailSource: text('email_source')
      .$type<RsvpEmailSource>()
      .default('account'),
    /** When the link sent to another address was used. */
    emailConfirmedAt: timestamptz('email_confirmed_at'),
    /** Names the only link that works. Null when none is waiting. The address is in the link. */
    emailLinkNonce: text('email_link_nonce'),
    emailLinkSentAt: timestamptz('email_link_sent_at'),
    emailLinkCount: integer('email_link_count').notNull().default(0),
    firstName: text('first_name').notNull(),
    /** Optional: the form may ask only for the first name. */
    lastName: text('last_name'),
    attendance: text('attendance').$type<RsvpAttendance>().notNull(),
    answers: jsonb('answers')
      .$type<Record<string, string | number | string[]>>()
      .notNull()
      .default({}),
    /** The language the guest saw the form in. */
    lang: text('lang').notNull(),
    /** When each consent was given. Null means it was not given. */
    contactConsentAt: timestamptz('contact_consent_at'),
    participantsConsentAt: timestamptz('participants_consent_at'),
    /** The `ref` as it arrived, also when it matches no code. */
    rawRef: text('raw_ref'),
    referrerPersonId: integer('referrer_person_id').references(
      () => people.id,
      { onDelete: 'set null' },
    ),
    utm: jsonb('utm').$type<Record<string, string>>(),
    /** True when the account's profile was created after this RSVP. */
    createdAccount: boolean('created_account').notNull().default(false),
    /** Set just before the email is sent, and cleared if that fails. */
    confirmationSentAt: timestamptz('confirmation_sent_at'),
    /** The same, for the first email with the join link: the confirmation or a later one. */
    joinLinkSentAt: timestamptz('join_link_sent_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('rsvp_registrations_event_sub_unique').on(table.eventId, table.sub),
    index('rsvp_registrations_sub_idx').on(table.sub),
    index('rsvp_registrations_person_id_idx').on(table.personId),
    index('rsvp_registrations_referrer_person_id_idx').on(
      table.referrerPersonId,
    ),
    check(
      'rsvp_registrations_attendance_check',
      sql`${table.attendance} IN (${sqlLiteralList(RSVP_ATTENDANCES)})`,
    ),
    check(
      'rsvp_registrations_email_source_check',
      sql`${table.emailSource} IS NULL OR (${table.email} IS NOT NULL AND ${
        table.emailSource
      } IN (${sqlLiteralList(RSVP_EMAIL_SOURCES)}))`,
    ),
  ],
).enableRLS();

/**
 * One invite code per person, made from their nickname once and never changed. The profile
 * handle is not used: it changes with a rename, and someone else could then take it.
 */
export const referralCodes = pgTable(
  'referral_codes',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull(),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('referral_codes_code_unique').on(table.code),
    unique('referral_codes_person_id_unique').on(table.personId),
    check(
      'referral_codes_code_check',
      sql`${table.code} ~ '^[a-z0-9][a-z0-9-]{0,39}$'`,
    ),
  ],
).enableRLS();

export type RsvpEvent = InferSelectModel<typeof rsvpEvents>;
export type NewRsvpEvent = InferInsertModel<typeof rsvpEvents>;
export type RsvpRegistration = InferSelectModel<typeof rsvpRegistrations>;
export type NewRsvpRegistration = InferInsertModel<typeof rsvpRegistrations>;
export type ReferralCode = InferSelectModel<typeof referralCodes>;
