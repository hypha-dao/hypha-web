-- Re-apply 0137_control_plane_audit_update_actions. The preview database for
-- this PR applied 0138_core_contributor_activity (since renamed to 0139) before
-- 0137 landed on main, and drizzle-kit migrate skips any migration whose
-- journal timestamp is older than the newest one applied, so 0137 never ran
-- there. Idempotent everywhere else (including production, which already has it).
-- Hand-authored (repo convention: every statement can be repeated; drizzle-kit is not used for authoring).

ALTER TABLE "control_plane_audit" DROP CONSTRAINT IF EXISTS "control_plane_audit_action_check";
--> statement-breakpoint
ALTER TABLE "control_plane_audit" ADD CONSTRAINT "control_plane_audit_action_check" CHECK ("action" IN ('channel.create', 'channel.rename', 'channel.activate', 'channel.suspend', 'channel.reactivate', 'channel.revoke', 'channel.resource', 'channel.option', 'client.create', 'client.rotate', 'client.suspend', 'client.reactivate', 'client.revoke', 'client.classify', 'client.scopes', 'client.origins', 'resource.disable', 'resource.enable', 'grant.create', 'grant.approve', 'grant.ceiling', 'grant.suspend', 'grant.reactivate', 'grant.revoke', 'share.create', 'share.end', 'include.add', 'include.remove', 'source.add', 'source.check', 'secret.read', 'reconcile.fix'));
