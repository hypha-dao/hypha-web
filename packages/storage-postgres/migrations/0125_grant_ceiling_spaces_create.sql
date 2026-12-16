-- spaces:create (#3010) joins the scopes a channel grant's ceiling may hold. Same rule as 0115
-- otherwise: not empty, always spaces:read, only issued scopes. Every existing ceiling stays valid.
ALTER TABLE "channel_client_grants" DROP CONSTRAINT IF EXISTS "channel_client_grants_scope_ceiling_check";
--> statement-breakpoint
ALTER TABLE "channel_client_grants" ADD CONSTRAINT "channel_client_grants_scope_ceiling_check" CHECK (cardinality("scope_ceiling") > 0 AND 'spaces:read' = ANY ("scope_ceiling") AND "scope_ceiling" <@ ARRAY['spaces:read', 'agreements:vote', 'signals:write', 'quests:write', 'spaces:create', 'offline_access']::text[]);
