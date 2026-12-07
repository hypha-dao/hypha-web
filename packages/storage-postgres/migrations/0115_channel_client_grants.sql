-- #2781 PR 3b: channel grants, per-channel MCP resources and channel-keyed space grants (kit K145, K147, K148).
-- 1. channel_client_grants: which clients a channel allows, one row per (channel, client), with a scope
--    ceiling and a status. client_id has no foreign key to as_oauth_client on purpose (a channel may allow a
--    metadata-document client before its first connection; the reconcile check reports orphans). The ceiling
--    holds only scopes of the authorization server's vocabulary (`AUTH_SERVER_SCOPES`, tied by a unit test)
--    and always spaces:read. RLS is on with no policies (as 0104, 0108). Writers are guarded by a test.
-- 2. The audit action list widens with the grant commands and channel.resource (the channel's resource row).
-- 3. Space grants (as_client_grant, as_client_grant_space) get a channel_id in their keys. Existing rows are
--    the Hypha channel's (every client today is on Hypha); the default keeps code that does not name a channel
--    yet (the version live while this migrates) writing Hypha rows. The foreign key from
--    as_client_grant_space.spaceId to spaces stays: only Hypha's Spaces can be granted one by one until PR 4.
-- 4. Data (idempotent; run again after the deploy for clients created in between, as 0112):
--    a. the Hypha channel's MCP resource <origin>/mcp/hypha next to each legacy <origin>/mcp row;
--    b. every client linked to a legacy /mcp resource is linked to /mcp/hypha too;
--    c. a consent that covers a legacy /mcp resource covers /mcp/hypha too (no new approval page);
--    d. one grant per existing client profile on its own channel, the ceiling being the client's scopes
--       (plus any scope its live refresh tokens carry, so no live connection is cut).
--    Migration 0112 is not changed: its exact-/mcp pattern must never match a channel resource.
-- Rollback: DROP TABLE channel_client_grants; restore the 0113 audit list; re-key as_client_grant(_space) on
--   (userId, clientId[, spaceId]) after deleting non-Hypha rows; DROP the channel_id columns. The /mcp/hypha
--   rows, links and consent entries are harmless while the code does not use them.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

CREATE TABLE IF NOT EXISTS "channel_client_grants" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT, "client_id" text NOT NULL, "scope_ceiling" text[] NOT NULL, "status" text NOT NULL DEFAULT 'pending', "requested_by_person_id" integer REFERENCES "people" ("id") ON DELETE SET NULL, "approved_by_person_id" integer REFERENCES "people" ("id") ON DELETE SET NULL, "note" text, "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), "revoked_at" timestamptz, CONSTRAINT "channel_client_grants_channel_client_unique" UNIQUE ("channel_id", "client_id"), CONSTRAINT "channel_client_grants_client_id_check" CHECK (length("client_id") BETWEEN 1 AND 255), CONSTRAINT "channel_client_grants_status_check" CHECK ("status" IN ('pending', 'active', 'suspended', 'revoked')), CONSTRAINT "channel_client_grants_scope_ceiling_check" CHECK (cardinality("scope_ceiling") > 0 AND 'spaces:read' = ANY ("scope_ceiling") AND "scope_ceiling" <@ ARRAY['spaces:read', 'agreements:vote', 'signals:write', 'quests:write', 'offline_access']::text[]), CONSTRAINT "channel_client_grants_note_check" CHECK ("note" IS NULL OR length("note") <= 500));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "channel_client_grants_client_id_idx" ON "channel_client_grants" ("client_id");
--> statement-breakpoint
ALTER TABLE "channel_client_grants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "control_plane_audit" DROP CONSTRAINT IF EXISTS "control_plane_audit_action_check";
--> statement-breakpoint
ALTER TABLE "control_plane_audit" ADD CONSTRAINT "control_plane_audit_action_check" CHECK ("action" IN ('channel.create', 'channel.rename', 'channel.activate', 'channel.suspend', 'channel.reactivate', 'channel.revoke', 'channel.resource', 'client.create', 'client.rotate', 'client.suspend', 'client.reactivate', 'client.revoke', 'client.classify', 'grant.create', 'grant.approve', 'grant.ceiling', 'grant.suspend', 'grant.reactivate', 'grant.revoke', 'source.add', 'source.check', 'secret.read', 'reconcile.fix'));
--> statement-breakpoint
ALTER TABLE "as_client_grant" ADD COLUMN IF NOT EXISTS "channel_id" uuid NOT NULL DEFAULT '8bab779e-6b85-41e9-b62b-b39bfcebebc5';
--> statement-breakpoint
ALTER TABLE "as_client_grant_space" ADD COLUMN IF NOT EXISTS "channel_id" uuid NOT NULL DEFAULT '8bab779e-6b85-41e9-b62b-b39bfcebebc5';
--> statement-breakpoint
ALTER TABLE "as_client_grant_space" DROP CONSTRAINT IF EXISTS "as_client_grant_space_grant_fkey";
--> statement-breakpoint
ALTER TABLE "as_client_grant_space" DROP CONSTRAINT IF EXISTS "as_client_grant_space_userId_clientId_fkey";
--> statement-breakpoint
ALTER TABLE "as_client_grant_space" DROP CONSTRAINT IF EXISTS "as_client_grant_space_pkey";
--> statement-breakpoint
ALTER TABLE "as_client_grant" DROP CONSTRAINT IF EXISTS "as_client_grant_pkey";
--> statement-breakpoint
ALTER TABLE "as_client_grant" ADD CONSTRAINT "as_client_grant_pkey" PRIMARY KEY ("userId", "clientId", "channel_id");
--> statement-breakpoint
ALTER TABLE "as_client_grant_space" ADD CONSTRAINT "as_client_grant_space_pkey" PRIMARY KEY ("userId", "clientId", "channel_id", "spaceId");
--> statement-breakpoint
ALTER TABLE "as_client_grant_space" ADD CONSTRAINT "as_client_grant_space_grant_fkey" FOREIGN KEY ("userId", "clientId", "channel_id") REFERENCES "as_client_grant" ("userId", "clientId", "channel_id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "as_client_grant" DROP CONSTRAINT IF EXISTS "as_client_grant_channel_id_fkey";
--> statement-breakpoint
ALTER TABLE "as_client_grant" ADD CONSTRAINT "as_client_grant_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels" ("id") ON DELETE RESTRICT;
--> statement-breakpoint
-- 4a. The Hypha channel's MCP resource, on the origin of each legacy /mcp row, with the same allowed scopes
-- (both are the MCP kind; the running server's seed and boot sync keep them in step with the write switch).
INSERT INTO "as_oauth_resource" ("id", "identifier", "name", "allowedScopes", "disabled", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, h."identifier", h."identifier", r."allowedScopes", false, now(), now()
FROM "as_oauth_resource" r
CROSS JOIN LATERAL (SELECT substring(r."identifier" FROM '^([Hh][Tt][Tt][Pp][Ss]?://[^/?#]+)/mcp(\?[^#]*)?$') || '/mcp/hypha' AS "identifier") h
WHERE r."identifier" ~ '^[Hh][Tt][Tt][Pp][Ss]?://[^/?#]+/mcp(\?[^#]*)?$'
ON CONFLICT ("identifier") DO NOTHING;
--> statement-breakpoint
-- 4b. Relink: a client linked to a legacy /mcp resource is linked to /mcp/hypha on the same origin.
INSERT INTO "as_oauth_client_resource" ("id", "clientId", "resourceId", "createdAt")
SELECT gen_random_uuid()::text, l."clientId", h."identifier", now()
FROM "as_oauth_client_resource" l
CROSS JOIN LATERAL (SELECT substring(l."resourceId" FROM '^([Hh][Tt][Tt][Pp][Ss]?://[^/?#]+)/mcp(\?[^#]*)?$') || '/mcp/hypha' AS "identifier") h
JOIN "as_oauth_resource" hr ON hr."identifier" = h."identifier"
WHERE l."resourceId" ~ '^[Hh][Tt][Tt][Pp][Ss]?://[^/?#]+/mcp(\?[^#]*)?$'
ON CONFLICT ("clientId", "resourceId") DO NOTHING;
--> statement-breakpoint
-- 4c. A person's consent for a legacy /mcp resource covers /mcp/hypha too (the library keeps one consent row
-- per person and client, with the resources of the last approval): re-adding the connector on /mcp/hypha
-- asks for sign-in at most, not a new approval. Nothing widens: same channel, same scopes.
UPDATE "as_oauth_consent" c
SET "resources" = c."resources" || x."add"
FROM (
  SELECT c2."id", jsonb_agg(DISTINCT h."identifier") AS "add"
  FROM "as_oauth_consent" c2
  CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(c2."resources") = 'array' THEN c2."resources" ELSE '[]'::jsonb END) e("v")
  CROSS JOIN LATERAL (SELECT substring(e."v" FROM '^([Hh][Tt][Tt][Pp][Ss]?://[^/?#]+)/mcp(\?[^#]*)?$') || '/mcp/hypha' AS "identifier") h
  WHERE e."v" ~ '^[Hh][Tt][Tt][Pp][Ss]?://[^/?#]+/mcp(\?[^#]*)?$'
    AND NOT (c2."resources" ? h."identifier")
  GROUP BY c2."id"
) x
WHERE c."id" = x."id";
--> statement-breakpoint
-- 4d. One grant per client profile on its own channel: active (revoked for a revoked profile), the ceiling
-- being the client's scopes within the vocabulary (all of it for a row without scopes, the library's rule)
-- plus any scope a live refresh token of the client carries. A client whose ceiling would lack spaces:read
-- gets none (reported by reconcile).
INSERT INTO "channel_client_grants" ("channel_id", "client_id", "scope_ceiling", "status", "revoked_at")
SELECT p."channel_id", p."client_id", x."ceiling",
  CASE WHEN p."status" = 'revoked' THEN 'revoked' ELSE 'active' END,
  CASE WHEN p."status" = 'revoked' THEN coalesce(p."revoked_at", now()) END
FROM "client_profiles" p
JOIN "as_oauth_client" c ON c."clientId" = p."client_id"
CROSS JOIN LATERAL (SELECT ARRAY(
  SELECT t."v" FROM unnest(ARRAY['spaces:read', 'agreements:vote', 'signals:write', 'quests:write', 'offline_access']::text[]) WITH ORDINALITY AS t("v", "i")
  WHERE c."scopes" IS NULL
     OR (jsonb_typeof(c."scopes") = 'array' AND c."scopes" ? t."v")
     OR EXISTS (SELECT 1 FROM "as_oauth_refresh_token" rt
                WHERE rt."clientId" = c."clientId" AND rt."revoked" IS NULL AND rt."expiresAt" > now()
                  AND jsonb_typeof(rt."scopes") = 'array' AND rt."scopes" ? t."v")
  ORDER BY t."i") AS "ceiling") x
WHERE 'spaces:read' = ANY (x."ceiling")
ON CONFLICT ("channel_id", "client_id") DO NOTHING;
