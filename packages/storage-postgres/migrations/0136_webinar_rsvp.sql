-- #3086: webinar RSVP. Additive only.
-- 1. rsvp_events: one row per episode ("events" is the activity log). form: the questions and their texts
--    per language; only a draft may have none.
-- 2. rsvp_registrations: one row per event and account (Privy account id). person_id stays null until the
--    account has a profile. Deleting a person keeps the RSVP without the link.
-- 3. referral_codes: one fixed code per person.
-- RLS is on with no policies (as 0104, 0108, 0135): read and written by the server only, over the owner
-- connection.
-- Works with the previous version live: it never names these tables.
-- Rollback: go back in code only and leave the tables: nothing else uses them. To remove them, first back up
--   all three with their data (the answers need the event's form, and the invite codes are fixed), then
--   DROP TABLE rsvp_registrations, rsvp_events, referral_codes. The migrator still counts this file as
--   applied, so to have them back restore that backup.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

CREATE TABLE IF NOT EXISTS "rsvp_events" ("id" serial PRIMARY KEY, "slug" text NOT NULL, "space_id" integer NOT NULL REFERENCES "spaces" ("id") ON DELETE RESTRICT, "title" text NOT NULL, "starts_at" timestamptz NOT NULL, "ends_at" timestamptz NOT NULL, "time_zone" text NOT NULL, "join_url" text, "status" text NOT NULL DEFAULT 'draft', "form" jsonb, "organiser_person_ids" integer[] NOT NULL DEFAULT '{}', "scheduled_item_id" integer REFERENCES "space_scheduled_items" ("id") ON DELETE SET NULL, "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), CONSTRAINT "rsvp_events_slug_unique" UNIQUE ("slug"), CONSTRAINT "rsvp_events_slug_check" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{0,79}$'), CONSTRAINT "rsvp_events_status_check" CHECK ("status" IN ('draft', 'open', 'closed')), CONSTRAINT "rsvp_events_form_check" CHECK ("status" = 'draft' OR "form" IS NOT NULL), CONSTRAINT "rsvp_events_dates_check" CHECK ("ends_at" > "starts_at"));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rsvp_events_space_id_idx" ON "rsvp_events" ("space_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rsvp_registrations" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "event_id" integer NOT NULL REFERENCES "rsvp_events" ("id") ON DELETE RESTRICT, "sub" text NOT NULL, "person_id" integer REFERENCES "people" ("id") ON DELETE SET NULL, "email" text NOT NULL, "first_name" text NOT NULL, "last_name" text, "attendance" text NOT NULL, "answers" jsonb NOT NULL DEFAULT '{}'::jsonb, "lang" text NOT NULL, "contact_consent_at" timestamptz, "participants_consent_at" timestamptz, "raw_ref" text, "referrer_person_id" integer REFERENCES "people" ("id") ON DELETE SET NULL, "utm" jsonb, "created_account" boolean NOT NULL DEFAULT false, "confirmation_sent_at" timestamptz, "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), CONSTRAINT "rsvp_registrations_event_sub_unique" UNIQUE ("event_id", "sub"), CONSTRAINT "rsvp_registrations_attendance_check" CHECK ("attendance" IN ('live', 'recording', 'both')));
--> statement-breakpoint
-- Only for preview databases that ran this file before the last name became optional.
ALTER TABLE "rsvp_registrations" ALTER COLUMN "last_name" DROP NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rsvp_registrations_sub_idx" ON "rsvp_registrations" ("sub");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rsvp_registrations_person_id_idx" ON "rsvp_registrations" ("person_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rsvp_registrations_referrer_person_id_idx" ON "rsvp_registrations" ("referrer_person_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "referral_codes" ("id" serial PRIMARY KEY, "code" text NOT NULL, "person_id" integer NOT NULL REFERENCES "people" ("id") ON DELETE CASCADE, "created_at" timestamptz NOT NULL DEFAULT now(), CONSTRAINT "referral_codes_code_unique" UNIQUE ("code"), CONSTRAINT "referral_codes_person_id_unique" UNIQUE ("person_id"), CONSTRAINT "referral_codes_code_check" CHECK ("code" ~ '^[a-z0-9][a-z0-9-]{0,39}$'));
--> statement-breakpoint
ALTER TABLE "rsvp_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "rsvp_registrations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "referral_codes" ENABLE ROW LEVEL SECURITY;
