-- #3088: when the guest was emailed the join link, in the confirmation or in an email of its own.
-- Additive only: a new empty column, no row is changed. Works with the previous version live, which never
-- names it. confirmation_sent_at (0136) is used from now on too: it was always empty.
-- Rollback: go back in code only and leave the column.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

ALTER TABLE "rsvp_registrations" ADD COLUMN IF NOT EXISTS "join_link_sent_at" timestamptz;
