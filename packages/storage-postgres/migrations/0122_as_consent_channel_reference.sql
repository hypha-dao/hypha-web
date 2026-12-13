-- #2981: an app's consent is kept per channel. The authorization server stores the channel id in the library's
--   consent reference ("referenceId"), so a person holds one consent row per (app, channel); the library copies
--   the reference to the authorization code and to every access and refresh token issued under it.
-- This fills the reference of every existing consent and token row from the row's own resources, by the rule the
--   token grant check uses: the channel an MCP resource names (`/mcp/<slug>`; the legacy `/mcp` is the `hypha`
--   channel), else the client's own channel (`client_profiles`); an MCP resource together with another resource
--   must name the client's own channel. A row whose channel cannot be worked out (two MCP channels, an unknown
--   slug, mixed channels, a client without a profile) is deleted: that app asks the person to connect it again.
-- Expired or revoked token rows are filled or deleted the same way; nothing can use them.
-- Works with the previous version live: it never reads the reference of a consent or token. A person who approves
--   an app between this migration and the deploy gets a row without a reference, which the new version does not
--   use: that app asks to connect again.
-- Rollback: UPDATE as_oauth_consent / as_oauth_refresh_token / as_oauth_access_token SET "referenceId" = NULL
--   (the previous version ignores it). Deleted rows cannot be restored; their apps connect again.
-- Hand-authored (repo convention; drizzle-kit generate/migrate/push are not used for authoring).

CREATE OR REPLACE FUNCTION "as_channel_of_resources_0122"("client" text, "res" jsonb) RETURNS uuid
LANGUAGE sql STABLE AS $$
  with items as (
    select r,
           r ~ '^[Hh][Tt][Tt][Pp][Ss]?://[^/?#]+/mcp([?#].*)?$' as legacy,
           r ~ '^[Hh][Tt][Tt][Pp][Ss]?://[^/?#]+/mcp/[a-z0-9][a-z0-9-]{1,62}$' as channel_path
      from jsonb_array_elements_text(
             case jsonb_typeof("res")
               when 'array' then "res"
               when 'string' then ("res" #>> '{}')::jsonb
               else '[]'::jsonb end) as r
  ),
  slugs as (
    select distinct case when channel_path
                         then substring(r from '/mcp/([a-z0-9][a-z0-9-]{1,62})$')
                         else 'hypha' end as slug
      from items where legacy or channel_path
  ),
  facts as (
    select (select count(*) from slugs) as slug_count,
           (select count(*) from items where not (legacy or channel_path)) as other_count,
           (select ch.id from channels ch where ch.slug = (select slug from slugs limit 1)) as mcp_channel,
           (select cp.channel_id from client_profiles cp where cp.client_id = "client") as own_channel
  )
  select case
           when slug_count > 1 then null
           when slug_count = 1 and other_count = 0 then mcp_channel
           when slug_count = 1 and mcp_channel = own_channel then mcp_channel
           when slug_count = 1 then null
           else own_channel
         end
    from facts
$$;
--> statement-breakpoint
UPDATE "as_oauth_consent"
   SET "referenceId" = "as_channel_of_resources_0122"("clientId", "resources")::text
 WHERE "referenceId" IS NULL OR "referenceId" = '';
--> statement-breakpoint
UPDATE "as_oauth_refresh_token"
   SET "referenceId" = "as_channel_of_resources_0122"("clientId", "resources")::text
 WHERE "referenceId" IS NULL OR "referenceId" = '';
--> statement-breakpoint
UPDATE "as_oauth_access_token"
   SET "referenceId" = "as_channel_of_resources_0122"("clientId", "resources")::text
 WHERE "referenceId" IS NULL OR "referenceId" = '';
--> statement-breakpoint
DELETE FROM "as_oauth_access_token" WHERE "referenceId" IS NULL OR "referenceId" = '';
--> statement-breakpoint
DELETE FROM "as_oauth_refresh_token" WHERE "referenceId" IS NULL OR "referenceId" = '';
--> statement-breakpoint
DELETE FROM "as_oauth_consent" WHERE "referenceId" IS NULL OR "referenceId" = '';
--> statement-breakpoint
DROP FUNCTION IF EXISTS "as_channel_of_resources_0122"(text, jsonb);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "as_oauth_consent_user_client_reference_idx" ON "as_oauth_consent" ("userId", "clientId", "referenceId");
