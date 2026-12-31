-- Core contributor time commitment: the share of full time a role takes, a
-- whole percent from 1 to 100.
-- Additive only: one nullable column with a CHECK that allows NULL. Roles
-- saved before this keep NULL and show no time commitment; nothing is
-- backfilled.
-- Works with the previous version live: it never names this column, so its
-- inserts leave it NULL and its reads do not select it.
-- Rollback: go back in code only and leave the column. To remove it:
--   ALTER TABLE space_core_contributors DROP COLUMN IF EXISTS time_commitment_percent;
--   (the CHECK goes with the column).
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push
-- are not used for authoring).

ALTER TABLE "space_core_contributors" ADD COLUMN IF NOT EXISTS "time_commitment_percent" integer;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_core_contributors" ADD CONSTRAINT "space_core_contributors_time_commitment_percent_check" CHECK ("time_commitment_percent" IS NULL OR "time_commitment_percent" BETWEEN 1 AND 100);
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
