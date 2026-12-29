-- Core contributor activity: MCP-posted updates about the work a core
-- contributor has done, shown on that person's detail page. Only that
-- person (the signed-in MCP user who holds the role) can post; anyone
-- who can see the detail page can read.
-- Also widens channel grant ceilings with `core-contributors:write`.
-- Additive only. RLS is on with no policies (as 0104, 0108, 0135, 0136,
-- 0138): read and written by the server only, over the owner connection.
-- Works with the previous version live: it never names this table.
-- Rollback: go back in code only and leave the table. To remove it, first
--   back up the rows, then DROP TABLE space_core_contributor_updates and
--   restore the 0131 grant-ceiling CHECK. The migrator still counts this
--   file as applied, so to have it back restore that backup.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push
-- are not used for authoring).

CREATE TABLE IF NOT EXISTS "space_core_contributor_updates" (
  "id" serial PRIMARY KEY,
  "space_id" integer NOT NULL REFERENCES "spaces" ("id") ON DELETE CASCADE,
  "person_id" integer NOT NULL REFERENCES "people" ("id") ON DELETE CASCADE,
  "author_person_id" integer REFERENCES "people" ("id") ON DELETE SET NULL,
  "author_name" text NOT NULL,
  "author_avatar_url" text,
  "text" text NOT NULL,
  "links" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "origin_kind" text NOT NULL,
  "origin_client_id" varchar(255),
  "origin_client_label" varchar(120),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "space_core_contributor_updates_origin_kind_check" CHECK ("origin_kind" IN ('app', 'hypha_assistant', 'mcp_client', 'api_client', 'space_key', 'hypha_intelligence', 'hypha_platform', 'unknown')),
  CONSTRAINT "space_core_contributor_updates_origin_client_check" CHECK (("origin_kind" NOT IN ('app', 'unknown', 'hypha_assistant') OR ("origin_client_id" IS NULL AND "origin_client_label" IS NULL)) AND ("origin_kind" NOT IN ('mcp_client', 'api_client', 'space_key') OR "origin_client_id" IS NOT NULL) AND ("origin_client_id" IS NULL OR length(btrim("origin_client_id")) BETWEEN 1 AND 255) AND ("origin_client_label" IS NULL OR length(btrim("origin_client_label")) BETWEEN 1 AND 120)),
  CONSTRAINT "space_core_contributor_updates_text_check" CHECK (length(btrim("text")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_core_contributor_updates_space_person_created_idx" ON "space_core_contributor_updates" ("space_id", "person_id", "created_at");
--> statement-breakpoint
ALTER TABLE "space_core_contributor_updates" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "channel_client_grants" DROP CONSTRAINT IF EXISTS "channel_client_grants_scope_ceiling_check";
--> statement-breakpoint
ALTER TABLE "channel_client_grants" ADD CONSTRAINT "channel_client_grants_scope_ceiling_check" CHECK (cardinality("scope_ceiling") > 0 AND 'spaces:read' = ANY ("scope_ceiling") AND "scope_ceiling" <@ ARRAY['spaces:read', 'agreements:vote', 'signals:write', 'quests:write', 'spaces:create', 'compass:write', 'pipeline:write', 'core-contributors:write', 'offline_access']::text[]);
