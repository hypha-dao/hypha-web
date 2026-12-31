-- App operations (#3010): an operation the wallet sent has an end time, and so has every reservation
-- of a Space's slug. Lives in every database, as 0124 and 0133.
--
-- When the operation was last compared with the chain; null before the first time.
ALTER TABLE "app_operations" ADD COLUMN IF NOT EXISTS "checked_at" timestamp with time zone;
--> statement-breakpoint
-- A submitted operation ends 24 hours after its approval. Until now "expires_at" kept the end of its
-- signing window.
UPDATE "app_operations" SET "expires_at" = "approved_at" + interval '24 hours' WHERE "status" = 'submitted' AND "approved_at" IS NOT NULL;
--> statement-breakpoint
-- A reservation without an end gets one: 24 hours from its last change, and one hour for the same person.
UPDATE "space_slugs" SET "expires_at" = "updated_at" + interval '24 hours', "retry_from" = coalesce("retry_from", "updated_at" + interval '1 hour') WHERE "state" = 'reserved' AND "expires_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "space_slugs" DROP CONSTRAINT IF EXISTS "space_slugs_state_check";
--> statement-breakpoint
ALTER TABLE "space_slugs" ADD CONSTRAINT "space_slugs_state_check" CHECK (("state" = 'owned' and "expires_at" is null) or ("state" = 'reserved' and "operation_id" is not null and "expires_at" is not null));
