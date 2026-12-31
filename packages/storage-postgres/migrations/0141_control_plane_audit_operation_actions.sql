-- #3010: the audit action list gains the commands for app operations (settle, purge). No data changes.
-- Works with the previous version live: it never writes the new actions.
-- Rollback: none needed. Keep the wider list: audit rows of the new actions may exist (append-only).
-- Hand-authored (repo convention: every statement can be repeated; drizzle-kit is not used for authoring).

ALTER TABLE "control_plane_audit" DROP CONSTRAINT IF EXISTS "control_plane_audit_action_check";
--> statement-breakpoint
ALTER TABLE "control_plane_audit" ADD CONSTRAINT "control_plane_audit_action_check" CHECK ("action" IN ('channel.create', 'channel.rename', 'channel.activate', 'channel.suspend', 'channel.reactivate', 'channel.revoke', 'channel.resource', 'channel.option', 'client.create', 'client.rotate', 'client.suspend', 'client.reactivate', 'client.revoke', 'client.classify', 'client.scopes', 'client.origins', 'resource.disable', 'resource.enable', 'grant.create', 'grant.approve', 'grant.ceiling', 'grant.suspend', 'grant.reactivate', 'grant.revoke', 'share.create', 'share.end', 'include.add', 'include.remove', 'source.add', 'source.check', 'secret.read', 'operation.settle', 'operation.purge', 'reconcile.fix'));
