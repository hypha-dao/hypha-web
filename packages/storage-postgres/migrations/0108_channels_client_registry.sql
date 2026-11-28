-- #2781 PR 1: the platform tables for channels, client profiles and their sources. Additive only.
-- A channel (tenant: Hypha, a white-label partner) owns its data source; a client (one authorization-server
-- OAuth app, by client_id) belongs to exactly one channel through its profile. Hypha is the first channel.
-- control_plane_audit is append-only (a trigger refuses UPDATE, DELETE and TRUNCATE).
-- No application code reads or writes these tables yet. RLS is on with no policies (as 0104): not exposed.
-- client_profiles.client_id has no foreign key to as_oauth_client on purpose (the AS owns its tables).
-- Rollback: DROP TABLE control_plane_audit, channel_sources, client_profiles, channels; DROP FUNCTION
--   control_plane_audit_append_only(), channels_slug_immutable() (no data elsewhere depends on them).
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

CREATE TABLE IF NOT EXISTS "channels" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "slug" text NOT NULL, "display_name" text NOT NULL, "owner_person_id" integer REFERENCES "people" ("id") ON DELETE SET NULL, "status" text NOT NULL DEFAULT 'pending', "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), "revoked_at" timestamptz, CONSTRAINT "channels_slug_unique" UNIQUE ("slug"), CONSTRAINT "channels_slug_check" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{1,62}$'), CONSTRAINT "channels_display_name_check" CHECK (length(btrim("display_name")) BETWEEN 1 AND 120), CONSTRAINT "channels_status_check" CHECK ("status" IN ('pending', 'active', 'suspended', 'revoked')));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "client_profiles" ("client_id" text PRIMARY KEY, "channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT, "kind" text NOT NULL, "display_name" text NOT NULL, "owner_person_id" integer REFERENCES "people" ("id") ON DELETE SET NULL, "contact_email" text, "description" text, "status" text NOT NULL DEFAULT 'pending', "allowed_origins" text[] NOT NULL DEFAULT '{}', "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), "revoked_at" timestamptz, CONSTRAINT "client_profiles_client_id_check" CHECK (length("client_id") BETWEEN 1 AND 255), CONSTRAINT "client_profiles_display_name_check" CHECK (length(btrim("display_name")) BETWEEN 1 AND 120), CONSTRAINT "client_profiles_kind_check" CHECK ("kind" IN ('first_party', 'integrator', 'mcp_host', 'white_label')), CONSTRAINT "client_profiles_status_check" CHECK ("status" IN ('pending', 'active', 'suspended', 'revoked')));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_profiles_channel_id_idx" ON "client_profiles" ("channel_id");
--> statement-breakpoint
-- secret_ref names where the source's connection secret lives (a scheme and a name), never the secret itself.
CREATE TABLE IF NOT EXISTS "channel_sources" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT, "source_type" text NOT NULL, "environment" text NOT NULL DEFAULT 'production', "level" text NOT NULL, "provider" text NOT NULL, "region" text, "status" text NOT NULL DEFAULT 'provisioning', "schema_version" text, "secret_ref" text NOT NULL, "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), CONSTRAINT "channel_sources_channel_type_environment_unique" UNIQUE ("channel_id", "source_type", "environment"), CONSTRAINT "channel_sources_source_type_check" CHECK ("source_type" IN ('postgres')), CONSTRAINT "channel_sources_environment_check" CHECK ("environment" ~ '^[a-z][a-z0-9-]{0,31}$'), CONSTRAINT "channel_sources_level_check" CHECK ("level" IN ('L0', 'L1', 'L2')), CONSTRAINT "channel_sources_provider_check" CHECK ("provider" IN ('neon')), CONSTRAINT "channel_sources_status_check" CHECK ("status" IN ('provisioning', 'active', 'suspended', 'retired')), CONSTRAINT "channel_sources_secret_ref_check" CHECK ("secret_ref" ~ '^(env|enc):[^[:space:]]+$' AND length("secret_ref") <= 4096 AND position('://' IN "secret_ref") = 0));
--> statement-breakpoint
-- No foreign keys: the trail outlives any later cleanup of the rows it names. No secrets in detail.
CREATE TABLE IF NOT EXISTS "control_plane_audit" ("id" bigserial PRIMARY KEY, "at" timestamptz NOT NULL DEFAULT now(), "actor" text NOT NULL, "action" text NOT NULL, "channel_id" uuid, "client_id" text, "source_id" uuid, "detail" jsonb NOT NULL DEFAULT '{}'::jsonb, CONSTRAINT "control_plane_audit_actor_check" CHECK (length(btrim("actor")) BETWEEN 1 AND 255), CONSTRAINT "control_plane_audit_action_check" CHECK ("action" IN ('channel.create', 'channel.activate', 'channel.suspend', 'channel.reactivate', 'channel.revoke', 'client.create', 'client.rotate', 'client.suspend', 'client.reactivate', 'client.revoke', 'client.classify', 'source.add', 'secret.read', 'reconcile.fix')));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "control_plane_audit_channel_id_idx" ON "control_plane_audit" ("channel_id", "at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "control_plane_audit_client_id_idx" ON "control_plane_audit" ("client_id", "at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "control_plane_audit_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'control_plane_audit is append-only (% refused)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "control_plane_audit_no_update_delete" ON "control_plane_audit";
--> statement-breakpoint
CREATE TRIGGER "control_plane_audit_no_update_delete" BEFORE UPDATE OR DELETE ON "control_plane_audit" FOR EACH ROW EXECUTE FUNCTION "control_plane_audit_append_only"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "control_plane_audit_no_truncate" ON "control_plane_audit";
--> statement-breakpoint
CREATE TRIGGER "control_plane_audit_no_truncate" BEFORE TRUNCATE ON "control_plane_audit" FOR EACH STATEMENT EXECUTE FUNCTION "control_plane_audit_append_only"();
--> statement-breakpoint
-- A channel's slug is its handle in ops, logs and the directory: it can change only while the channel is pending.
CREATE OR REPLACE FUNCTION "channels_slug_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."slug" IS DISTINCT FROM OLD."slug" AND OLD."status" <> 'pending' THEN
    RAISE EXCEPTION 'channels.slug cannot change once the channel has left pending' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "channels_slug_immutable" ON "channels";
--> statement-breakpoint
CREATE TRIGGER "channels_slug_immutable" BEFORE UPDATE OF "slug" ON "channels" FOR EACH ROW EXECUTE FUNCTION "channels_slug_immutable"();
--> statement-breakpoint
ALTER TABLE "channels" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "client_profiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "channel_sources" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "control_plane_audit" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The Hypha channel: the same fixed id in every environment (HYPHA_CHANNEL_ID in schema/channels.ts).
INSERT INTO "channels" ("id", "slug", "display_name", "status") VALUES ('8bab779e-6b85-41e9-b62b-b39bfcebebc5', 'hypha', 'Hypha', 'active') ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Its source is the platform database the app already uses; secret_ref names the existing variable only.
INSERT INTO "channel_sources" ("channel_id", "source_type", "environment", "level", "provider", "status", "secret_ref") VALUES ('8bab779e-6b85-41e9-b62b-b39bfcebebc5', 'postgres', 'production', 'L0', 'neon', 'active', 'env:DEFAULT_DB_URL') ON CONFLICT DO NOTHING;
