-- #2781 PR 2: every existing authorization-server client gets the MCP resource link and a default
-- profile on the Hypha channel, before per-client resource enforcement is switched on. Data only.
-- The MCP resource is the configured resource whose path is exactly /mcp, query allowed (the AS rule,
-- `kindOfResource` in packages/auth-server/src/config.ts); its row is seeded by the running AS.
-- Idempotent: production migrates before the new code is live, so the same two statements are
-- run again after deploy to cover clients created in between (ON CONFLICT DO NOTHING).
-- Rollback: none needed (links and profiles are harmless with enforcement off).
-- Hand-authored (repo convention; drizzle-kit generate/migrate/push are not used for authoring).

INSERT INTO "as_oauth_client_resource" ("id", "clientId", "resourceId", "createdAt")
SELECT gen_random_uuid()::text, c."clientId", r."identifier", now()
FROM "as_oauth_client" c
CROSS JOIN "as_oauth_resource" r
WHERE r."identifier" ~ '^[Hh][Tt][Tt][Pp][Ss]?://[^/?#]+/mcp(\?[^#]*)?$'
ON CONFLICT ("clientId", "resourceId") DO NOTHING;
--> statement-breakpoint
-- Display name: the client's own name, else its trimmed client id; control characters removed,
-- capped at the CHECK's 120 characters. A client id that is blank once trimmed gets no profile
-- (it could not satisfy the display name CHECK; reported by the reconcile check).
INSERT INTO "client_profiles" ("client_id", "channel_id", "kind", "display_name", "status")
SELECT c."clientId", '8bab779e-6b85-41e9-b62b-b39bfcebebc5', 'mcp_host',
  left(coalesce(nullif(btrim(regexp_replace(c."name", '[[:cntrl:]]+', ' ', 'g')), ''), btrim(c."clientId")), 120),
  'active'
FROM "as_oauth_client" c
WHERE length(c."clientId") BETWEEN 1 AND 255 AND btrim(c."clientId") <> ''
ON CONFLICT ("client_id") DO NOTHING;
