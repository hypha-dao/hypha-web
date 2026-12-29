-- Core contributor roles: a member proposes a named role (duration, expected
-- compensation, frequency, period, tokens, responsibilities). When the
-- Agreements proposal is accepted on-chain, the row becomes active and the
-- person is listed on the space overview.
-- Additive only. RLS is on with no policies (as 0104, 0108, 0135, 0136):
-- read and written by the server only, over the owner connection.
-- Works with the previous version live: it never names this table.
-- Rollback: go back in code only and leave the table. To remove it, first
--   back up the rows, then DROP TABLE space_core_contributors. The migrator
--   still counts this file as applied, so to have it back restore that backup.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push
-- are not used for authoring).

CREATE TABLE IF NOT EXISTS "space_core_contributors" (
  "id" serial PRIMARY KEY,
  "space_id" integer NOT NULL REFERENCES "spaces" ("id") ON DELETE CASCADE,
  "person_id" integer NOT NULL REFERENCES "people" ("id") ON DELETE CASCADE,
  "document_id" integer NOT NULL REFERENCES "documents" ("id") ON DELETE CASCADE,
  "role_title" text NOT NULL,
  "duration_value" integer NOT NULL,
  "duration_unit" text NOT NULL,
  "frequency" text NOT NULL,
  "compensation_period" text NOT NULL,
  "payouts" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "responsibilities" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "status" text NOT NULL DEFAULT 'proposed',
  "starts_at" timestamptz,
  "ends_at" timestamptz,
  "creator_person_id" integer REFERENCES "people" ("id") ON DELETE SET NULL,
  "origin_kind" text NOT NULL,
  "origin_client_id" varchar(255),
  "origin_client_label" varchar(120),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "space_core_contributors_duration_value_check" CHECK ("duration_value" > 0),
  CONSTRAINT "space_core_contributors_duration_unit_check" CHECK ("duration_unit" IN ('days', 'weeks', 'months', 'years')),
  CONSTRAINT "space_core_contributors_frequency_check" CHECK ("frequency" IN ('weekly', 'monthly', 'quarterly', 'annually', 'one_time')),
  CONSTRAINT "space_core_contributors_compensation_period_check" CHECK ("compensation_period" IN ('week', 'month', 'quarter', 'year', 'one_time')),
  CONSTRAINT "space_core_contributors_status_check" CHECK ("status" IN ('proposed', 'active', 'rejected', 'expired')),
  CONSTRAINT "space_core_contributors_origin_kind_check" CHECK ("origin_kind" IN ('app', 'hypha_assistant', 'mcp_client', 'api_client', 'space_key', 'hypha_intelligence', 'hypha_platform', 'unknown')),
  CONSTRAINT "space_core_contributors_origin_client_check" CHECK (("origin_kind" NOT IN ('app', 'unknown', 'hypha_assistant') OR ("origin_client_id" IS NULL AND "origin_client_label" IS NULL)) AND ("origin_kind" NOT IN ('mcp_client', 'api_client', 'space_key') OR "origin_client_id" IS NOT NULL) AND ("origin_client_id" IS NULL OR length(btrim("origin_client_id")) BETWEEN 1 AND 255) AND ("origin_client_label" IS NULL OR length(btrim("origin_client_label")) BETWEEN 1 AND 120)),
  CONSTRAINT "space_core_contributors_document_id_unique" UNIQUE ("document_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_core_contributors_space_id_idx" ON "space_core_contributors" ("space_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_core_contributors_person_id_idx" ON "space_core_contributors" ("person_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_core_contributors_document_id_idx" ON "space_core_contributors" ("document_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_core_contributors_space_status_idx" ON "space_core_contributors" ("space_id", "status");
--> statement-breakpoint
ALTER TABLE "space_core_contributors" ENABLE ROW LEVEL SECURITY;
