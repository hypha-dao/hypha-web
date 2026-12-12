-- Shared quest discussion: drafts get a Matrix room that is carried into the
-- proposed/voting document and the accepted quest (`space_quests.chat_room_id`).
-- Additive. Existing drafts keep a null room and get one on first open.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push
-- are not used for authoring).
-- Rollback: ALTER TABLE space_quest_drafts DROP COLUMN IF EXISTS chat_room_id;

ALTER TABLE "space_quest_drafts" ADD COLUMN IF NOT EXISTS "chat_room_id" text;
