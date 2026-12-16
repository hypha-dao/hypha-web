-- One unpublished quest per source draft per space. A retry POST after 201
-- must resume that row instead of inserting `-retry` / `-retry-2`.
-- Dedupe first: keep the linked proposal row if any, else the lowest id.
-- Additive. Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit
-- generate/migrate/push are not used for authoring).
-- Numbered 0125 after 0124_space_quest_source_draft.
-- Rollback: DROP INDEX IF EXISTS "space_quests_source_draft_proposed_unique";

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY space_id, source_draft_id
      ORDER BY (proposal_document_id IS NOT NULL) DESC, id ASC
    ) AS rn
  FROM space_quests
  WHERE source_draft_id IS NOT NULL AND status = 'proposed'
)
DELETE FROM space_quests WHERE id IN (SELECT id FROM ranked WHERE rn > 1);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "space_quests_source_draft_proposed_unique"
  ON "space_quests" ("space_id", "source_draft_id")
  WHERE "source_draft_id" IS NOT NULL AND "status" = 'proposed';
