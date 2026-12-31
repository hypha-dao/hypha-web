-- #3010: the hourly prepare limit counts a person's newest operations, across their apps. No data changes.
-- Works with the previous version live. Rollback: DROP INDEX IF EXISTS "app_operations_person_created_idx".
-- Hand-authored (repo convention: every statement can be repeated; drizzle-kit is not used for authoring).

CREATE INDEX IF NOT EXISTS "app_operations_person_created_idx" ON "app_operations" ("person_id", "created_at" DESC);
