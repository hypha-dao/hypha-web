-- The Space-to-channel index (#2784): which channel has a slug and which channel owns an on-chain
-- Space. Slugs are unique across all channels. Hypha's Spaces are indexed by a trigger on "spaces",
-- in the transaction that writes the Space.
--
-- Everything here commits together or not at all. "spaces" is locked against writes (reads go on)
-- from before the trigger exists until the commit, so no Space can be written between the backfill
-- and the trigger. If the lock is not free within 10 seconds the migration fails and changes nothing.
--
-- In a channel's own database these tables and the trigger exist too, and are never read.
--
-- The whole file must run in one transaction, as the migrator runs it: statement by statement in
-- autocommit, the lock ends with its own statement and the 10-second limit does not apply. By hand:
-- psql --single-transaction --set ON_ERROR_STOP=1 --file <this file>.
--
-- Rollback: DROP TRIGGER "spaces_channel_index" ON "spaces"; that alone restores the behavior of
-- before. To turn it on again, run this whole file again (every statement can be repeated). First
-- settle the slugs that Spaces changed while the trigger was off, listed by
--   SELECT s.slug, s.channel_id, s.state, s.web3_space_id, p.id AS space_id
--   FROM space_slugs s LEFT JOIN spaces p ON p.slug = s.slug
--   WHERE (p.id IS NOT NULL AND (s.channel_id <> '8bab779e-6b85-41e9-b62b-b39bfcebebc5' OR s.state = 'reserved'
--       OR (s.operation_id IS NOT NULL AND s.web3_space_id IS DISTINCT FROM p.web3_space_id)))
--     OR (p.id IS NULL AND s.channel_id = '8bab779e-6b85-41e9-b62b-b39bfcebebc5' AND s.state = 'owned'
--       AND s.operation_id IS NOT NULL);
-- A row with a space_id: a Hypha Space took a slug an app holds; it stops the migration, or leaves
-- the slug with the app's Space. A row without: an app's Space on Hypha gave the slug up (renamed
-- or deleted), and the slug stays taken. Skip a row whose operation is still submitted.
SET LOCAL lock_timeout = '10s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "space_slugs" (
	"slug" text PRIMARY KEY NOT NULL,
	"channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT,
	"state" text NOT NULL,
	"web3_space_id" integer,
	"operation_id" text,
	"reserved_for_sub" text,
	"retry_from" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "space_slugs_state_check" CHECK (("state" = 'owned' and "expires_at" is null) or ("state" = 'reserved' and "operation_id" is not null))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_slugs_web3_space_id_idx" ON "space_slugs" USING btree ("web3_space_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "space_owners" (
	"web3_space_id" integer PRIMARY KEY NOT NULL,
	"channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "space_slugs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "space_owners" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Runs after the row is written, so the constraints of "spaces" itself answer first, as before. A
-- slug or an on-chain Space of another channel is refused as a duplicate key. SECURITY DEFINER: the
-- index has row level security and no policies, and the role that writes "spaces" may not own it.
-- It refuses to run as the trigger of any other table.
CREATE OR REPLACE FUNCTION "spaces_channel_index"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
	hypha constant uuid := '8bab779e-6b85-41e9-b62b-b39bfcebebc5';
BEGIN
	IF TG_RELID IS DISTINCT FROM 'public.spaces'::regclass THEN
		RAISE EXCEPTION 'spaces_channel_index runs only on spaces' USING ERRCODE = 'insufficient_privilege';
	END IF;
	-- A deleted Space, or the old slug of a renamed one, frees the slug. The owner entry stays: the
	-- Space still exists on chain.
	IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.slug IS DISTINCT FROM NEW.slug) THEN
		DELETE FROM space_slugs WHERE slug = OLD.slug AND channel_id = hypha AND state = 'owned';
	END IF;
	IF TG_OP = 'DELETE' THEN
		RETURN NULL;
	END IF;
	IF TG_OP = 'UPDATE' AND OLD.slug IS NOT DISTINCT FROM NEW.slug
		AND OLD.web3_space_id IS NOT DISTINCT FROM NEW.web3_space_id THEN
		RETURN NULL;
	END IF;

	-- Free, already Hypha's, or a reservation that has run out. A claim of an app operation on the
	-- Hypha channel is taken only by that Space's own row (the same on-chain id), never by another.
	INSERT INTO space_slugs AS s (slug, channel_id, state, web3_space_id)
	VALUES (NEW.slug, hypha, 'owned', NEW.web3_space_id)
	ON CONFLICT (slug) DO UPDATE
		SET channel_id = hypha, state = 'owned', web3_space_id = EXCLUDED.web3_space_id,
			operation_id = CASE WHEN s.state = 'owned' THEN s.operation_id END,
			reserved_for_sub = NULL, retry_from = NULL, expires_at = NULL, updated_at = now()
		WHERE (s.state = 'owned' AND s.channel_id = hypha
				AND (s.operation_id IS NULL OR s.web3_space_id IS NOT DISTINCT FROM EXCLUDED.web3_space_id))
			OR (s.state = 'reserved' AND s.expires_at <= clock_timestamp());
	IF NOT FOUND THEN
		RAISE EXCEPTION 'duplicate key value violates unique constraint "spaces_slug_unique"'
			USING ERRCODE = 'unique_violation', CONSTRAINT = 'spaces_slug_unique', TABLE = 'spaces',
				DETAIL = 'The slug is taken in another channel.';
	END IF;

	IF NEW.web3_space_id IS NOT NULL THEN
		INSERT INTO space_owners AS o (web3_space_id, channel_id)
		VALUES (NEW.web3_space_id, hypha)
		ON CONFLICT (web3_space_id) DO UPDATE SET updated_at = now() WHERE o.channel_id = hypha;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'duplicate key value violates unique constraint "space_owners_web3_space_id"'
				USING ERRCODE = 'unique_violation', CONSTRAINT = 'space_owners_web3_space_id', TABLE = 'spaces',
					DETAIL = 'The on-chain Space belongs to another channel.';
		END IF;
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
LOCK TABLE "spaces" IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "spaces_channel_index" ON "spaces";
--> statement-breakpoint
CREATE TRIGGER "spaces_channel_index" AFTER INSERT OR DELETE OR UPDATE OF "slug", "web3_space_id" ON "spaces" FOR EACH ROW EXECUTE FUNCTION "spaces_channel_index"();
--> statement-breakpoint
-- Every existing Space is Hypha's. Run again after a time without the trigger, it also drops the
-- slugs that Spaces gave up meanwhile. Several rows on one on-chain id share its owner entry.
DELETE FROM "space_slugs" s WHERE s."channel_id" = '8bab779e-6b85-41e9-b62b-b39bfcebebc5' AND s."state" = 'owned' AND s."operation_id" IS NULL AND NOT EXISTS (SELECT 1 FROM "spaces" p WHERE p."slug" = s."slug");
--> statement-breakpoint
INSERT INTO "space_slugs" ("slug", "channel_id", "state", "web3_space_id") SELECT "slug", '8bab779e-6b85-41e9-b62b-b39bfcebebc5', 'owned', "web3_space_id" FROM "spaces" ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
-- A Hypha slug taken by another Space meanwhile gets that Space's on-chain id. App claims stay.
UPDATE "space_slugs" s SET "web3_space_id" = p."web3_space_id", "updated_at" = now() FROM "spaces" p WHERE p."slug" = s."slug" AND s."channel_id" = '8bab779e-6b85-41e9-b62b-b39bfcebebc5' AND s."state" = 'owned' AND s."operation_id" IS NULL AND s."web3_space_id" IS DISTINCT FROM p."web3_space_id";
--> statement-breakpoint
INSERT INTO "space_owners" ("web3_space_id", "channel_id") SELECT DISTINCT "web3_space_id", '8bab779e-6b85-41e9-b62b-b39bfcebebc5'::uuid FROM "spaces" WHERE "web3_space_id" IS NOT NULL ON CONFLICT ("web3_space_id") DO NOTHING;
--> statement-breakpoint
-- The check: a Space missing from the index undoes the whole migration.
DO $$
DECLARE
	missing integer;
BEGIN
	SELECT count(*) INTO missing FROM spaces p
	WHERE NOT EXISTS (SELECT 1 FROM space_slugs s WHERE s.slug = p.slug AND s.state = 'owned'
			AND s.channel_id = '8bab779e-6b85-41e9-b62b-b39bfcebebc5')
		OR (p.web3_space_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM space_owners o
			WHERE o.web3_space_id = p.web3_space_id AND o.channel_id = '8bab779e-6b85-41e9-b62b-b39bfcebebc5'));
	IF missing > 0 THEN
		RAISE EXCEPTION 'space index: % Space(s) are not indexed as Hypha''s', missing;
	END IF;
END;
$$;
--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
