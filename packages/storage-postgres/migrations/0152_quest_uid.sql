-- #3167: one permanent id for a quest, shared by its draft and the quest made from it. EXPAND step.
-- Adds uid (NOT NULL, unique in each table) to space_quest_drafts and space_quests, and fills existing rows.
-- Format: `quest_` and a UUIDv7 in the TypeID suffix encoding, the same as newQuestUid() in packages/core.
-- Existing rows take the time part from created_at. A draft shares its id with the oldest quest made from it;
-- any other quest of that draft, and quests whose draft is gone, get their own.
-- The DEFAULT stays in this migration on purpose: code that does not send a uid yet (the previous deploy, other
-- branches) must keep inserting. A later CONTRACT migration drops the default and the function.
-- Rollback: ALTER TABLE space_quests DROP COLUMN uid; ALTER TABLE space_quest_drafts DROP COLUMN uid;
--   DROP FUNCTION quest_uid_default(timestamptz); (loses the ids, so only while nothing refers to them).
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

CREATE OR REPLACE FUNCTION "quest_uid_default"("at" timestamptz DEFAULT clock_timestamp()) RETURNS text LANGUAGE sql VOLATILE AS $$
  WITH u AS (
    SELECT lpad(to_hex(floor(extract(epoch FROM "at") * 1000)::bigint), 12, '0')
      || '7' || substr(replace(gen_random_uuid()::text, '-', ''), 14) AS hex
  ), b AS (
    SELECT B'00' || ('x' || hex)::bit(128) AS bits FROM u
  )
  SELECT 'quest_' || string_agg(
    substr('0123456789abcdefghjkmnpqrstvwxyz', substring(bits FROM i * 5 + 1 FOR 5)::bit(5)::int + 1, 1),
    '' ORDER BY i
  )
  FROM b, generate_series(0, 25) AS i
$$;
--> statement-breakpoint
ALTER TABLE "space_quest_drafts" ADD COLUMN IF NOT EXISTS "uid" text;
--> statement-breakpoint
ALTER TABLE "space_quests" ADD COLUMN IF NOT EXISTS "uid" text;
--> statement-breakpoint
UPDATE "space_quest_drafts" SET "uid" = "quest_uid_default"("created_at" AT TIME ZONE 'utc') WHERE "uid" IS NULL;
--> statement-breakpoint
UPDATE "space_quests" AS q SET "uid" = d."uid"
FROM "space_quest_drafts" AS d
WHERE q."uid" IS NULL
  AND q."id" = (SELECT min(f."id") FROM "space_quests" AS f WHERE f."source_draft_id" = d."id");
--> statement-breakpoint
UPDATE "space_quests" SET "uid" = "quest_uid_default"("created_at" AT TIME ZONE 'utc') WHERE "uid" IS NULL;
--> statement-breakpoint
ALTER TABLE "space_quest_drafts" ALTER COLUMN "uid" SET DEFAULT "quest_uid_default"(), ALTER COLUMN "uid" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "space_quests" ALTER COLUMN "uid" SET DEFAULT "quest_uid_default"(), ALTER COLUMN "uid" SET NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "space_quest_drafts_uid_unique" ON "space_quest_drafts" ("uid");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "space_quests_uid_unique" ON "space_quests" ("uid");
