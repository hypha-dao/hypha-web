-- #2781 PR 4: a channel decides whether its signal votes are also recorded on chain.
-- channels.publish_votes_onchain: true by default (Hypha and every channel opt out, not in). The signal
--   vote mirror to the Signals contract is sent only for a channel where it is true. Existing rows get true,
--   which is today's behaviour.
-- control_plane_audit: the action list gains 'channel.option' (a change of a channel setting).
-- Works with the previous version live: it never names the column, and its inserts get the default.
-- Rollback: ALTER TABLE channels DROP COLUMN publish_votes_onchain; DELETE the 'channel.option' audit rows is
--   not possible (append-only): re-adding the 0115 list needs those rows gone, so leave the list widened.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

ALTER TABLE "channels" ADD COLUMN IF NOT EXISTS "publish_votes_onchain" boolean NOT NULL DEFAULT true;
--> statement-breakpoint
ALTER TABLE "control_plane_audit" DROP CONSTRAINT IF EXISTS "control_plane_audit_action_check";
--> statement-breakpoint
ALTER TABLE "control_plane_audit" ADD CONSTRAINT "control_plane_audit_action_check" CHECK ("action" IN ('channel.create', 'channel.rename', 'channel.activate', 'channel.suspend', 'channel.reactivate', 'channel.revoke', 'channel.resource', 'channel.option', 'client.create', 'client.rotate', 'client.suspend', 'client.reactivate', 'client.revoke', 'client.classify', 'grant.create', 'grant.approve', 'grant.ceiling', 'grant.suspend', 'grant.reactivate', 'grant.revoke', 'source.add', 'source.check', 'secret.read', 'reconcile.fix'));
