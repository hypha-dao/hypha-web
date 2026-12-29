-- Re-apply 0137_control_plane_audit_update_actions. This PR's preview database
-- applied 0137_space_task_board (when 1798392878127) before 0137 landed on main
-- with an earlier timestamp, so drizzle-kit migrate skipped main's 0137.
-- Idempotent everywhere else: DROP CONSTRAINT IF EXISTS, then ADD.
ALTER TABLE "control_plane_audit" DROP CONSTRAINT IF EXISTS "control_plane_audit_action_check";
--> statement-breakpoint
ALTER TABLE "control_plane_audit" ADD CONSTRAINT "control_plane_audit_action_check" CHECK ("action" IN ('channel.create', 'channel.rename', 'channel.activate', 'channel.suspend', 'channel.reactivate', 'channel.revoke', 'channel.resource', 'channel.option', 'client.create', 'client.rotate', 'client.suspend', 'client.reactivate', 'client.revoke', 'client.classify', 'client.scopes', 'client.origins', 'resource.disable', 'resource.enable', 'grant.create', 'grant.approve', 'grant.ceiling', 'grant.suspend', 'grant.reactivate', 'grant.revoke', 'share.create', 'share.end', 'include.add', 'include.remove', 'source.add', 'source.check', 'secret.read', 'reconcile.fix'));
