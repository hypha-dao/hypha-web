-- #2781 PR 3: encrypted source secrets for the channel ops script, and two more audit actions.
-- control_plane_secrets holds ciphertext only (AES-256-GCM, the row id and the key id are bound into
-- the authenticated data). channel_sources.secret_ref points at a row here as `enc:<id>`; the
-- registry row never holds a secret. `tier` says which key encrypted it: `app` (the request-path key)
-- or `ops` (the key that lives only in the ops environment). RLS is on with no policies (as 0104).
-- The audit action list stays closed: this widens it with channel.rename and source.check.
-- Additive. Rollback: DROP TABLE control_plane_secrets; re-add control_plane_audit_action_check with
-- the 0108 list (no rows use the new actions before PR 3's script runs).
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

CREATE TABLE IF NOT EXISTS "control_plane_secrets" ("id" uuid PRIMARY KEY, "tier" text NOT NULL, "key_id" text NOT NULL, "payload" text NOT NULL, "created_at" timestamptz NOT NULL DEFAULT now(), CONSTRAINT "control_plane_secrets_tier_check" CHECK ("tier" IN ('app', 'ops')), CONSTRAINT "control_plane_secrets_key_id_check" CHECK ("key_id" ~ '^[A-Za-z0-9_-]{1,32}$'), CONSTRAINT "control_plane_secrets_payload_check" CHECK ("payload" ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' AND length("payload") <= 20000));
--> statement-breakpoint
ALTER TABLE "control_plane_secrets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "control_plane_audit" DROP CONSTRAINT IF EXISTS "control_plane_audit_action_check";
--> statement-breakpoint
ALTER TABLE "control_plane_audit" ADD CONSTRAINT "control_plane_audit_action_check" CHECK ("action" IN ('channel.create', 'channel.rename', 'channel.activate', 'channel.suspend', 'channel.reactivate', 'channel.revoke', 'client.create', 'client.rotate', 'client.suspend', 'client.reactivate', 'client.revoke', 'client.classify', 'source.add', 'source.check', 'secret.read', 'reconcile.fix'));
