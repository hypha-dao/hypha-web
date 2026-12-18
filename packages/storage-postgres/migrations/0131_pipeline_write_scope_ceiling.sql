-- Pipeline MCP write scope (`pipeline:write`) on channel grant ceilings.
-- Widens 0129 (`compass:write`) rather than replacing it. Idempotent: DROP IF EXISTS then ADD.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

ALTER TABLE "channel_client_grants" DROP CONSTRAINT IF EXISTS "channel_client_grants_scope_ceiling_check";
--> statement-breakpoint
ALTER TABLE "channel_client_grants" ADD CONSTRAINT "channel_client_grants_scope_ceiling_check" CHECK (cardinality("scope_ceiling") > 0 AND 'spaces:read' = ANY ("scope_ceiling") AND "scope_ceiling" <@ ARRAY['spaces:read', 'agreements:vote', 'signals:write', 'quests:write', 'spaces:create', 'compass:write', 'pipeline:write', 'offline_access']::text[]);
