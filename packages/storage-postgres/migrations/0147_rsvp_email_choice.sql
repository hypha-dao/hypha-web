-- #3153: a guest chooses where the event emails go.
-- email becomes optional: it is empty until the guest has proven an address. From now on the app stores it
-- encrypted; rows written before stay as they are and the app does not read them as an address: the guest's
-- next save, or a cleanup by hand, replaces them.
-- email_source: 'account' or 'confirmed'. The default marks the existing rows, and the rows that the previous
-- version still adds during the release. The check allows an email without a source, so that the previous
-- version can also write over a row of this one.
-- email_link_*: the one link that works, and the counts for its limits. Never the address typed.
-- Works with the previous version live. Rollback: leave the columns, and go back only to code that can read
-- the encrypted emails and accepts a row without one. The version before this one does neither: it sends to
-- and exports the stored text or the empty value, until each guest's next save.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

ALTER TABLE "rsvp_registrations" ALTER COLUMN "email" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "rsvp_registrations" ADD COLUMN IF NOT EXISTS "email_source" text DEFAULT 'account';
--> statement-breakpoint
ALTER TABLE "rsvp_registrations" ADD COLUMN IF NOT EXISTS "email_confirmed_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "rsvp_registrations" ADD COLUMN IF NOT EXISTS "email_link_nonce" text;
--> statement-breakpoint
ALTER TABLE "rsvp_registrations" ADD COLUMN IF NOT EXISTS "email_link_sent_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "rsvp_registrations" ADD COLUMN IF NOT EXISTS "email_link_count" integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "rsvp_registrations" DROP CONSTRAINT IF EXISTS "rsvp_registrations_email_source_check";
--> statement-breakpoint
ALTER TABLE "rsvp_registrations" ADD CONSTRAINT "rsvp_registrations_email_source_check" CHECK ("email_source" IS NULL OR ("email" IS NOT NULL AND "email_source" IN ('account', 'confirmed')));
