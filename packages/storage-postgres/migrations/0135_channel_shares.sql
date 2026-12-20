-- #2785: which channel shares its Spaces with which, and which channel includes them. Additive only.
-- 1. channel_shares: written for the sharing channel (channel_id). The scope ceiling is the most the other
--    channel's apps may do there; only spaces:read for now (#2805 widens the CHECK).
-- 2. channel_inclusions: written for the receiving channel (channel_id): whose Spaces its apps show.
--    Two tables, one per side, so a command for one side never changes the other side's row. A pair has an
--    effect only while both rows and both channels are active. No request reads these tables yet.
-- 3. "all" is reserved as a channel slug (a later request means every channel by it). The migration fails,
--    changing nothing, if a channel already has it.
-- 4. The audit action list gains the share and include commands.
-- RLS is on with no policies (as 0104, 0108): not exposed.
-- Works with the previous version live: it never names these tables or the new actions.
-- Rollback: DROP TABLE channel_inclusions, channel_shares; DROP the channels_slug_reserved_check constraint.
--   Keep the widened audit list: audit rows of the new actions may exist (append-only). The shares and
--   inclusions are lost (the audit trail keeps what was set). The migrator still counts this file as applied,
--   so to have the tables back run it by hand (every statement can be repeated), before code that needs them.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

CREATE TABLE IF NOT EXISTS "channel_shares" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT, "shared_with_channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT, "scope_ceiling" text[] NOT NULL, "status" text NOT NULL DEFAULT 'active', "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), "ended_at" timestamptz, CONSTRAINT "channel_shares_pair_unique" UNIQUE ("channel_id", "shared_with_channel_id"), CONSTRAINT "channel_shares_not_self_check" CHECK ("channel_id" <> "shared_with_channel_id"), CONSTRAINT "channel_shares_status_check" CHECK ("status" IN ('active', 'ended')), CONSTRAINT "channel_shares_scope_ceiling_check" CHECK ("scope_ceiling" = ARRAY['spaces:read']::text[]));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "channel_shares_shared_with_channel_id_idx" ON "channel_shares" ("shared_with_channel_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "channel_inclusions" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT, "included_channel_id" uuid NOT NULL REFERENCES "channels" ("id") ON DELETE RESTRICT, "status" text NOT NULL DEFAULT 'active', "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), "ended_at" timestamptz, CONSTRAINT "channel_inclusions_pair_unique" UNIQUE ("channel_id", "included_channel_id"), CONSTRAINT "channel_inclusions_not_self_check" CHECK ("channel_id" <> "included_channel_id"), CONSTRAINT "channel_inclusions_status_check" CHECK ("status" IN ('active', 'ended')));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "channel_inclusions_included_channel_id_idx" ON "channel_inclusions" ("included_channel_id");
--> statement-breakpoint
ALTER TABLE "channel_shares" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "channel_inclusions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "channels" DROP CONSTRAINT IF EXISTS "channels_slug_reserved_check";
--> statement-breakpoint
ALTER TABLE "channels" ADD CONSTRAINT "channels_slug_reserved_check" CHECK ("slug" NOT IN ('all'));
--> statement-breakpoint
ALTER TABLE "control_plane_audit" DROP CONSTRAINT IF EXISTS "control_plane_audit_action_check";
--> statement-breakpoint
ALTER TABLE "control_plane_audit" ADD CONSTRAINT "control_plane_audit_action_check" CHECK ("action" IN ('channel.create', 'channel.rename', 'channel.activate', 'channel.suspend', 'channel.reactivate', 'channel.revoke', 'channel.resource', 'channel.option', 'client.create', 'client.rotate', 'client.suspend', 'client.reactivate', 'client.revoke', 'client.classify', 'grant.create', 'grant.approve', 'grant.ceiling', 'grant.suspend', 'grant.reactivate', 'grant.revoke', 'share.create', 'share.end', 'include.add', 'include.remove', 'source.add', 'source.check', 'secret.read', 'reconcile.fix'));
