-- Proposal drafts: an unfinished create-proposal form of one person in one
-- space, for every proposal type. Private to the person who created it: the
-- server names `author_person_id` on every read and write. A draft is not a
-- document and not a proposal; submitting stays a step the person takes in
-- the app, and the draft is removed once the proposal is published.
-- `proposal_type` is the key of the create form; `payload` holds its values.
-- Also widens channel grant ceilings with `proposals:write` (an AI app writing
-- proposal drafts in the person's name).
-- Additive only. RLS is on with no policies (as 0104, 0108, 0135, 0136,
-- 0143, 0144): read and written by the server only, over the owner connection.
-- Works with the previous version live: it never names this table, and no
-- grant it wrote holds the new scope.
-- Rollback: go back in code only and leave the table. To remove it, first
--   back up the rows, then DROP TABLE proposal_drafts and restore the 0144
--   grant-ceiling CHECK (after removing `proposals:write` from any ceiling).
--   The migrator still counts this file as applied, so to have it back
--   restore that backup.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push
-- are not used for authoring).

CREATE TABLE IF NOT EXISTS "proposal_drafts" (
  "id" serial PRIMARY KEY,
  "space_id" integer NOT NULL REFERENCES "spaces" ("id") ON DELETE CASCADE,
  "author_person_id" integer NOT NULL REFERENCES "people" ("id") ON DELETE CASCADE,
  "proposal_type" text NOT NULL,
  "title" text NOT NULL DEFAULT '',
  "payload" jsonb NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "proposal_drafts_proposal_type_check" CHECK (length(btrim("proposal_type")) BETWEEN 1 AND 64),
  CONSTRAINT "proposal_drafts_title_check" CHECK (length("title") <= 200),
  CONSTRAINT "proposal_drafts_payload_check" CHECK (jsonb_typeof("payload") = 'object')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "proposal_drafts_author_updated_idx" ON "proposal_drafts" ("author_person_id", "updated_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "proposal_drafts_space_author_idx" ON "proposal_drafts" ("space_id", "author_person_id");
--> statement-breakpoint
ALTER TABLE "proposal_drafts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "channel_client_grants" DROP CONSTRAINT IF EXISTS "channel_client_grants_scope_ceiling_check";
--> statement-breakpoint
ALTER TABLE "channel_client_grants" ADD CONSTRAINT "channel_client_grants_scope_ceiling_check" CHECK (cardinality("scope_ceiling") > 0 AND 'spaces:read' = ANY ("scope_ceiling") AND "scope_ceiling" <@ ARRAY['spaces:read', 'agreements:vote', 'signals:write', 'quests:write', 'spaces:create', 'compass:write', 'pipeline:write', 'core-contributors:write', 'proposals:write', 'offline_access']::text[]);
