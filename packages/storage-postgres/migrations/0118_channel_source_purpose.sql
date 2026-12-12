-- #2781 PR 4: route every request to the channel's source.
-- 1. channel_sources.purpose: what a source is for (`main` = the channel's data, read by the request resolver;
--    later e.g. `matrix`). A closed format, not a closed list (as `environment`): lowercase, starts with a letter.
--    Existing rows are the channels' main sources: the column default fills them with `main`.
--    The unique key becomes (channel, source type, purpose, environment), so a channel can hold a main and a
--    Matrix Postgres source in the same environment. The old key is a subset of the new one's columns, so every
--    existing row still fits.
-- 2. as_client_grant_space.spaceId loses its foreign key to spaces(id): a grant on another channel names Spaces
--    of that channel's own database. The app checks the ids against the channel's source before it stores
--    them, and `reconcile` reports Hypha grants that name no Hypha Space. The index on "spaceId" stays.
--    Removing a Space no longer deletes its grant rows: a stale id reads nothing (the access rules never
--    reach a Space that does not exist) and reconcile reports it.
-- Works with the previous version live: it never names the purpose, and its inserts get the default.
-- Rollback: delete rows whose purpose is not `main`; DROP the new unique key; ADD the old key
--   (channel_id, source_type, environment); DROP COLUMN purpose; delete grant rows naming no Space and ADD the
--   foreign key back (`as_client_grant_space_spaceId_fkey`, on delete cascade).
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

ALTER TABLE "channel_sources" ADD COLUMN IF NOT EXISTS "purpose" text NOT NULL DEFAULT 'main';
--> statement-breakpoint
ALTER TABLE "channel_sources" DROP CONSTRAINT IF EXISTS "channel_sources_purpose_check";
--> statement-breakpoint
ALTER TABLE "channel_sources" ADD CONSTRAINT "channel_sources_purpose_check" CHECK ("purpose" ~ '^[a-z][a-z0-9-]{0,31}$');
--> statement-breakpoint
ALTER TABLE "channel_sources" DROP CONSTRAINT IF EXISTS "channel_sources_channel_type_purpose_environment_unique";
--> statement-breakpoint
ALTER TABLE "channel_sources" ADD CONSTRAINT "channel_sources_channel_type_purpose_environment_unique" UNIQUE ("channel_id", "source_type", "purpose", "environment");
--> statement-breakpoint
ALTER TABLE "channel_sources" DROP CONSTRAINT IF EXISTS "channel_sources_channel_type_environment_unique";
--> statement-breakpoint
ALTER TABLE "as_client_grant_space" DROP CONSTRAINT IF EXISTS "as_client_grant_space_spaceId_fkey";
