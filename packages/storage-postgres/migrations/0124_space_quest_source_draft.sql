-- Bind a proposed quest to the draft revision it was created from so consume
-- cannot delete a different visible draft, and a retry POST can resume this
-- unpublished quest instead of inserting another. Nullable: quests created
-- without a draft keep both columns null. ON DELETE SET NULL so consuming the
-- draft does not block and later retries skip consume.
-- Additive. Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit
-- generate/migrate/push are not used for authoring).
-- Numbered 0124 because #3015 is adding 0123_compass_write_scope_ceiling.sql.
-- Rollback: ALTER TABLE space_quests DROP COLUMN IF EXISTS source_draft_updated_at;
--           ALTER TABLE space_quests DROP COLUMN IF EXISTS source_draft_id;

ALTER TABLE "space_quests" ADD COLUMN IF NOT EXISTS "source_draft_id" integer;
--> statement-breakpoint
ALTER TABLE "space_quests" ADD COLUMN IF NOT EXISTS "source_draft_updated_at" timestamp;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quests" ADD CONSTRAINT "space_quests_source_draft_id_space_quest_drafts_id_fk" FOREIGN KEY ("source_draft_id") REFERENCES "public"."space_quest_drafts"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_quests_source_draft_id_idx" ON "space_quests" ("source_draft_id");
